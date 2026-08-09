const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { PrismaClient } = require('@prisma/client');

const app = express();
const prisma = new PrismaClient();

// 1. 서버가 같은 폴더에 있는 HTML/JS/CSS 파일들을 정적 파일로 읽을 수 있게 허용
app.use(express.static(path.join(__dirname)));

// 2. 누군가 사이트 URL(주소)로 접속하면 index.html 파일을 띄워주도록 설정
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// 미들웨어 설정
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*", methods: ['GET', 'POST'] } });

// 업로드 폴더 설정
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}
app.use('/uploads', express.static(uploadDir));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});
const upload = multer({ storage });

// ----------------------------------------------
// 1. 소켓 통신 (쪽지 기능)
// ----------------------------------------------
io.on('connection', (socket) => {
  console.log('사용자 연결됨:', socket.id);

  socket.on('join_room', (roomId) => {
    socket.join(roomId);
  });

  socket.on('send_message', async (data) => {
    try {
      const { roomId, sender, senderId, text } = data;

      // DB 저장을 위해 기본 유저 연결
      let user = await prisma.user.findFirst();
      if (!user) {
        user = await prisma.user.create({
          data: { email: 'test@ewha.ac.kr', studentType: 'student' }
        });
      }

      // 채팅방 존재 여부 확인 및 생성
      let room = await prisma.chatRoom.findUnique({ where: { id: roomId } });
      if (!room) {
        // 임시로 첫번째 등록된 상품과 연결 (실제 서비스시 productId 필요)
        const product = await prisma.product.findFirst();
        if (product) {
          room = await prisma.chatRoom.create({
            data: { id: roomId, productId: product.id }
          });
        }
      }

      if (room) {
        const newMessage = await prisma.chatMessage.create({
          data: {
            roomId: roomId,
            senderId: user.id,
            text: text
          }
        });
        io.to(roomId).emit('receive_message', newMessage);
      }
    } catch (error) {
      console.error('메시지 DB 저장 실패:', error);
    }
  });
});

// ----------------------------------------------
// 2. REST API (물품 조회 및 등록)
// ----------------------------------------------

// 물품 목록 조회 API
app.get('/api/products', async (req, res) => {
  try {
    const products = await prisma.product.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(products);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 물품 등록 API
app.post('/api/products', async (req, res) => {
  console.log('------------------------------------');
  console.log('1. 프론트엔드에서 들어온 데이터:', req.body);

  try {
    const body = Array.isArray(req.body) ? req.body[req.body.length - 1] : (req.body || {});

    // 1. 유저 확인 및 생성
    let user = await prisma.user.findFirst();
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: 'test@ewha.ac.kr',
          studentType: 'student'
        }
      });
    }

    // 2. 값 타입 강제 변환 및 안전값 처리
    const titleVal = String(body.title || body.name || body.content || '제목 없음');
    const categoryVal = String(body.category || body.cat || 'life');
    const typeVal = String(body.type || 'share');
    const priceVal = Math.max(0, parseInt(body.price, 10) || 0);
    const contentVal = String(body.note || body.content || body.description || '');
    const conditionVal = String(body.cond || body.condition || '새 상품');
    
    // 이미지 주소/데이터 처리
    let imageVal = body.photoData || body.imageUrl || null;
    if (typeof imageVal !== 'string') imageVal = null;

    // 3. DB 저장 시도
    const newProduct = await prisma.product.create({
      data: {
        title: titleVal,
        category: categoryVal,
        type: typeVal,
        price: priceVal,
        content: contentVal,
        imageUrl: imageVal,
        condition: conditionVal,
        userId: user.id // 🌟 connect 연관관계 대신 userId 직접 전달 (에러 방지)
      }
    });

    console.log('2. DB 저장 성공:', newProduct);
    res.json(newProduct);

  } catch (error) {
    console.error('❌ 백엔드 DB 저장 실패 원인:', error);
    res.status(500).json({ 
      error: 'DB 저장 실패', 
      details: error.message 
    });
  }
});


// 물품 삭제 API
app.delete('/api/products/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // DB에서 해당 id의 물품 삭제
    await prisma.product.delete({
      where: { id: Number(id) }
    });

    res.json({ message: '물품이 성공적으로 삭제되었습니다.' });
  } catch (error) {
    console.error('삭제 오류:', error);
    res.status(500).json({ error: '물품 삭제 중 오류가 발생했습니다.' });
  }
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`서버가 포트 ${PORT}에서 정상 작동 중입니다!`));