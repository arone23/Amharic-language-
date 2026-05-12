const express = require('express');
const http = require('http');
const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');
const fs = require('fs');

require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST'] } });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/amharic-learning';
const JWT_SECRET = process.env.JWT_SECRET || 'amharic-secret-key';
const PORT = process.env.PORT || 4000;
const USE_MEMORY_DB = process.env.USE_MEMORY_DB !== 'false';

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false
});

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || true }));
app.use(limiter);
app.use(express.json());
app.use(express.static(path.join(__dirname)));
app.use('/uploads', express.static(uploadsDir));

const upload = multer({ dest: uploadsDir, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (req, file, cb) => {
  if (!['audio/webm', 'audio/ogg', 'audio/wav'].includes(file.mimetype)) {
    return cb(new Error('Only audio files are allowed'));
  }
  cb(null, true);
}});

// Try MongoDB, fall back to in-memory storage
let isUsingMemoryDb = false;
let memoryDb = {
  users: {},
  messages: [],
  lessons: []
};

const LESSON_DATA = {
  alphabet: [
    { title: 'ሀ', example: 'ha', description: 'First Amharic syllable.' },
    { title: 'ለ', example: 'le', description: 'Second syllable in the fidel.' },
    { title: 'ሐ', example: 'ḥa', description: 'A voiceless aspirated sound.' },
    { title: 'መ', example: 'me', description: 'Common consonant in Amharic words.' },
    { title: 'ሠ', example: 'se', description: 'A rare but important letter.' },
    { title: 'ረ', example: 're', description: 'The rolling R sound.' },
    { title: 'ሰ', example: 'se', description: 'Similar to se but different pronunciation.' },
    { title: 'ሸ', example: 'she', description: 'The sh sound.' },
    { title: 'ቀ', example: 'ke', description: 'Velar stop consonant.' },
    { title: 'ቤ', example: 'be', description: 'The b sound.' }
  ],
  vocabulary: [
    { title: 'ሰላም', example: 'selam', description: 'Peace / Hello.' },
    { title: 'እንደምን አለህ?', example: 'endemineh?', description: 'How are you? (to a male).' },
    { title: 'እናመሰግናለን', example: 'enamashegnalen', description: 'We thank you.' },
    { title: 'እባክህ', example: 'ebakih', description: 'Please.' },
    { title: 'ደህና ነህ?', example: 'dehna neh?', description: 'Are you well?' },
    { title: 'አበባ', example: 'abeba', description: 'Flower.' },
    { title: 'ውሀ', example: 'uha', description: 'Water.' },
    { title: 'ቤት', example: 'bet', description: 'House.' },
    { title: 'ስሞ ምንድን ነው?', example: 'simo mindin new?', description: 'What is his name?' },
    { title: 'የቅደም ተቀደም', example: 'ye-qedem teqedem', description: 'To go forward / previous.' },
    { title: 'አብ', example: 'ab', description: 'Father.' },
    { title: 'ወይ', example: 'way', description: 'Mother.' },
    { title: 'ወንድ', example: 'wend', description: 'Boy / Man.' },
    { title: 'ሴት', example: 'set', description: 'Woman / Girl.' },
    { title: 'ወጪ', example: 'wechi', description: 'Expense / Cost.' }
  ],
  grammar: [
    { title: 'SOV word order', example: 'እኔ ቤት እገባለሁ', description: 'I will enter the house. Subject-Object-Verb order.' },
    { title: 'Definite suffix -u', example: 'ቤቱ', description: 'Add -u for the definite article on masculine singular nouns.' },
    { title: 'Plural suffix -och', example: 'ቤቶች', description: 'Use -och for plural objects.' },
    { title: 'Present habitual', example: 'እየተገባሁ ነኝ', description: 'I am entering / I usually enter (continuous action).' },
    { title: 'Copula ነው', example: 'ይህ ቤት ነው', description: 'This is a house. ነው means is.' },
    { title: 'Negation አይ-', example: 'አይሄድም', description: 'He/she does not go. Prefix አይ- negates present tense.' },
    { title: 'Past tense -ሁ', example: 'ሄድሁ', description: 'I went (past tense marker -ሁ for first person).' },
    { title: 'Future ይ- + -ል', example: 'ይሄዳል', description: 'He/she will go (future tense construction).' },
    { title: 'Genitive possession', example: 'የ + possessor', description: 'Use የ prefix to indicate possession: የ አባቴ ቤት (my fathers house).' },
    { title: 'Conditional ወደ', example: 'ወደ ቤት ሄደ', description: 'ወደ means to and creates directional meaning.' }
  ],
  culture: [
    { title: 'Coffee ceremony', example: 'ቡና በግምት', description: 'A traditional Ethiopian coffee ceremony (buna) is a major social ritual where coffee is roasted, ground, and brewed in front of guests.' },
    { title: 'Family respect', example: 'አባቴ ሲያገልግል እክብራለሁ', description: 'Respect for elders is central in Ethiopian culture. Hierarchy and deference structure social interactions.' },
    { title: 'Holiday greetings', example: 'እንኳን ለእምነት ደስ አለን', description: 'Greetings are often tied to religious and cultural celebrations like Timkat and Meskel.' },
    { title: 'Tej tradition', example: 'ጠጅ', description: 'Tej is a traditional honey wine consumed at celebrations and social gatherings.' },
    { title: 'Doro Wat', example: 'ዶሮ ዋት', description: 'Doro Wat (spicy chicken stew) is a signature Ethiopian dish served with injera bread.' },
    { title: 'Proverbs ምሳሌ', example: 'ፈዓዳ በርቷ ፈዓዳ ሰብቷ', description: 'Amharic proverbs often use poetic language to convey wisdom and cultural values.' },
    { title: 'Timkat Festival', example: 'ጥምቃት', description: 'Timkat is Epiphany celebration (January 19) commemorating Jesus baptism with water rituals.' },
    { title: 'Cross symbol', example: '✝', description: 'The Ethiopian cross (often ornate) is deeply significant in Orthodox Christianity and Ethiopian identity.' }
  ]
};

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateLessonCategory(category) {
  return ['alphabet', 'vocabulary', 'grammar', 'culture'].includes(category);
}

function getMemoryUserById(id) {
  return Object.values(memoryDb.users).find(user => user.id === id);
}

function getMemoryUserByEmail(email) {
  return memoryDb.users[normalizeEmail(email)];
}

memoryDb.lessons = LESSON_DATA;

mongoose.connect(MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('✓ MongoDB connected'))
  .catch(err => {
    console.warn('⚠ MongoDB unavailable, using in-memory database');
    isUsingMemoryDb = USE_MEMORY_DB;
  });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  progress: {
    alphabet: { type: Number, default: 0 },
    vocabulary: { type: Number, default: 0 },
    grammar: { type: Number, default: 0 },
    culture: { type: Number, default: 0 },
    practice: { type: Number, default: 0 }
  },
  completedLessons: {
    alphabet: { type: [String], default: [] },
    vocabulary: { type: [String], default: [] },
    grammar: { type: [String], default: [] },
    culture: { type: [String], default: [] }
  },
  friends: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  createdAt: { type: Date, default: Date.now }
});

const messageSchema = new mongoose.Schema({
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, default: '' },
  audioUrl: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);
const Message = mongoose.model('Message', messageSchema);

function generateToken(user) {
  return jwt.sign({ id: user._id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
}

function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authorization header' });
  }
  const token = authHeader.split(' ')[1];
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(401).json({ error: 'Invalid token' });
    req.user = decoded;
    next();
  });
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);
    if (!name || !normalizedEmail || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (!validateEmail(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    if (isUsingMemoryDb) {
      if (getMemoryUserByEmail(normalizedEmail)) {
        return res.status(400).json({ error: 'Email already registered.' });
      }
      const hashedPassword = await bcrypt.hash(password, 10);
      const userId = 'user_' + Date.now();
      const newUser = {
        id: userId,
        name,
        email: normalizedEmail,
        password: hashedPassword,
        progress: { alphabet: 0, vocabulary: 0, grammar: 0, culture: 0, practice: 0 },
        completedLessons: { alphabet: [], vocabulary: [], grammar: [], culture: [] },
        friends: []
      };
      memoryDb.users[normalizedEmail] = newUser;
      const token = jwt.sign({ id: userId, email: normalizedEmail, name }, JWT_SECRET, { expiresIn: '7d' });
      console.log(`✓ New user created (memory): ${normalizedEmail}`);
      return res.json({ token, user: { id: userId, name, email: normalizedEmail, progress: newUser.progress, completedLessons: newUser.completedLessons, friends: [] } });
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) return res.status(400).json({ error: 'Email already registered.' });
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email: normalizedEmail, password: hashedPassword });
    const token = generateToken(user);
    console.log(`✓ New user created: ${normalizedEmail}`);
    res.json({ token, user: { id: user._id, name: user.name, email: user.email, progress: user.progress, completedLessons: user.completedLessons, friends: [] } });
  } catch (error) {
    console.error('✗ Signup error:', error.message);
    res.status(500).json({ error: 'Signup failed: ' + error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    if (!validateEmail(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    if (isUsingMemoryDb) {
      const user = getMemoryUserByEmail(normalizedEmail);
      if (!user) return res.status(400).json({ error: 'Invalid credentials.' });
      const match = await bcrypt.compare(password, user.password);
      if (!match) return res.status(400).json({ error: 'Invalid credentials.' });
      const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
      console.log(`✓ User logged in (memory): ${normalizedEmail}`);
      return res.json({ token, user: { id: user.id, name: user.name, email: user.email, progress: user.progress, completedLessons: user.completedLessons, friends: [] } });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(400).json({ error: 'Invalid credentials.' });
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ error: 'Invalid credentials.' });
    const token = generateToken(user);
    res.json({ token, user: { id: user._id, name: user.name, email: user.email, progress: user.progress, completedLessons: user.completedLessons, friends: [] } });
  } catch (error) {
    console.error('✗ Login error:', error.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/api/profile', authenticate, async (req, res) => {
  try {
    if (isUsingMemoryDb) {
      const user = getMemoryUserById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      const friends = user.friends.map(friendId => getMemoryUserById(friendId)).filter(Boolean).map(f => ({ id: f.id, name: f.name, email: f.email, progress: f.progress }));
      return res.json({ user: { id: user.id, name: user.name, email: user.email, progress: user.progress, completedLessons: user.completedLessons, friends } });
    }

    const user = await User.findById(req.user.id).populate('friends', 'name email progress');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user: { id: user._id, name: user.name, email: user.email, progress: user.progress, completedLessons: user.completedLessons, friends: user.friends } });
  } catch (error) {
    console.error('✗ Profile error:', error.message);
    res.status(500).json({ error: 'Profile fetch failed' });
  }
});

app.post('/api/progress', authenticate, async (req, res) => {
  try {
    const updates = req.body.progress || {};
    const allowedKeys = ['alphabet', 'vocabulary', 'grammar', 'culture', 'practice'];
    if (typeof updates !== 'object') {
      return res.status(400).json({ error: 'Invalid progress data.' });
    }

    if (isUsingMemoryDb) {
      const user = getMemoryUserById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      Object.keys(updates).forEach(key => {
        if (allowedKeys.includes(key) && typeof updates[key] === 'number') {
          user.progress[key] = Math.max(0, Math.min(100, updates[key]));
        }
      });
      return res.json({ progress: user.progress });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    Object.keys(updates).forEach(key => {
      if (allowedKeys.includes(key) && typeof updates[key] === 'number') {
        user.progress[key] = Math.max(0, Math.min(100, updates[key]));
      }
    });
    await user.save();
    res.json({ progress: user.progress });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to save progress.' });
  }
});

app.get('/api/leaderboard', async (req, res) => {
  try {
    if (isUsingMemoryDb) {
      const leaderboard = Object.values(memoryDb.users).sort((a, b) => {
        const scoreA = a.progress.alphabet + a.progress.vocabulary + a.progress.grammar + a.progress.culture + a.progress.practice;
        const scoreB = b.progress.alphabet + b.progress.vocabulary + b.progress.grammar + b.progress.culture + b.progress.practice;
        return scoreB - scoreA;
      }).slice(0, 10);
      return res.json({ leaderboard: leaderboard.map(u => ({ id: u.id, name: u.name, email: u.email, progress: u.progress })) });
    }
    
    const users = await User.find().sort({ 'progress.alphabet': -1, 'progress.vocabulary': -1, 'progress.grammar': -1, 'progress.culture': -1, 'progress.practice': -1 }).limit(10);
    res.json({ leaderboard: users.map(u => ({ id: u._id, name: u.name, email: u.email, progress: u.progress })) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load leaderboard.' });
  }
});

app.get('/api/lessons', authenticate, (req, res) => {
  try {
    if (isUsingMemoryDb) {
      return res.json({ lessons: memoryDb.lessons });
    }
    res.json({ lessons: LESSON_DATA });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load lessons.' });
  }
});

app.post('/api/lessons/complete', authenticate, async (req, res) => {
  try {
    const { category, title } = req.body;
    if (!validateLessonCategory(category) || !title) {
      return res.status(400).json({ error: 'Valid lesson category and title are required.' });
    }

    if (isUsingMemoryDb) {
      const user = getMemoryUserById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      if (!user.completedLessons[category].includes(title)) {
        user.completedLessons[category].push(title);
        user.progress[category] = Math.min(100, user.progress[category] + 10);
      }
      return res.json({ completedLessons: user.completedLessons, progress: user.progress });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!user.completedLessons[category].includes(title)) {
      user.completedLessons[category].push(title);
      user.progress[category] = Math.min(100, user.progress[category] + 10);
    }
    await user.save();
    res.json({ completedLessons: user.completedLessons, progress: user.progress });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to complete lesson.' });
  }
});

app.get('/api/lessons/progress', authenticate, async (req, res) => {
  try {
    if (isUsingMemoryDb) {
      const user = getMemoryUserById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      const progressData = {
        progress: user.progress,
        completedLessons: user.completedLessons,
        totalLessons: {
          alphabet: LESSON_DATA.alphabet.length,
          vocabulary: LESSON_DATA.vocabulary.length,
          grammar: LESSON_DATA.grammar.length,
          culture: LESSON_DATA.culture.length
        }
      };
      return res.json(progressData);
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const progressData = {
      progress: user.progress,
      completedLessons: user.completedLessons,
      totalLessons: {
        alphabet: LESSON_DATA.alphabet.length,
        vocabulary: LESSON_DATA.vocabulary.length,
        grammar: LESSON_DATA.grammar.length,
        culture: LESSON_DATA.culture.length
      }
    };
    res.json(progressData);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to fetch progress.' });
  }
});

app.get('/api/friends', authenticate, async (req, res) => {
  try {
    if (isUsingMemoryDb) {
      const user = getMemoryUserById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      const friends = user.friends.map(friendId => getMemoryUserById(friendId)).filter(Boolean).map(f => ({ id: f.id, name: f.name, email: f.email, progress: f.progress }));
      return res.json({ friends });
    }
    const user = await User.findById(req.user.id).populate('friends', 'name email progress');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ friends: user.friends });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load friends.' });
  }
});

app.post('/api/friends/add', authenticate, async (req, res) => {
  try {
    const friendEmail = normalizeEmail(req.body.friendEmail);
    if (!friendEmail) return res.status(400).json({ error: 'Friend email is required.' });

    if (!validateEmail(friendEmail)) {
      return res.status(400).json({ error: 'Enter a valid friend email.' });
    }

    if (isUsingMemoryDb) {
      const friend = getMemoryUserByEmail(friendEmail);
      if (!friend) return res.status(404).json({ error: 'Friend not found.' });
      const user = getMemoryUserById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found.' });
      if (user.friends.includes(friend.id)) return res.status(400).json({ error: 'Already friends.' });
      user.friends.push(friend.id);
      return res.json({ friend: { id: friend.id, name: friend.name, email: friend.email } });
    }

    const friend = await User.findOne({ email: friendEmail });
    if (!friend) return res.status(404).json({ error: 'Friend not found.' });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.friends.includes(friend._id)) return res.status(400).json({ error: 'Already friends.' });
    user.friends.push(friend._id);
    await user.save();
    res.json({ friend: { id: friend._id, name: friend.name, email: friend.email } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to add friend.' });
  }
});

app.post('/api/messages/send', authenticate, async (req, res) => {
  try {
    const { recipientId, text, audioUrl } = req.body;
    if (!recipientId) return res.status(400).json({ error: 'Recipient is required.' });

    if (isUsingMemoryDb) {
      const recipient = getMemoryUserById(recipientId);
      if (!recipient) return res.status(404).json({ error: 'Recipient not found.' });
      const sender = getMemoryUserById(req.user.id);
      if (!sender) return res.status(404).json({ error: 'Sender not found.' });
      const messageObject = {
        id: 'msg_' + Date.now(),
        sender: sender.id,
        recipient: recipient.id,
        text: text || '',
        audioUrl: audioUrl || '',
        createdAt: new Date()
      };
      memoryDb.messages.push(messageObject);
      const message = {
        id: messageObject.id,
        sender: { id: sender.id, name: sender.name, email: sender.email },
        recipientId: recipient.id,
        text: messageObject.text,
        audioUrl: messageObject.audioUrl,
        createdAt: messageObject.createdAt
      };
      io.to(recipient.id.toString()).emit('chat:message', message);
      return res.json({ message });
    }

    const message = await Message.create({ sender: req.user.id, recipient: recipientId, text: text || '', audioUrl: audioUrl || '' });
    const populated = await message.populate('sender', 'name email');
    io.to(recipientId.toString()).emit('chat:message', {
      id: populated._id,
      sender: { id: populated.sender._id, name: populated.sender.name, email: populated.sender.email },
      recipientId,
      text: populated.text,
      audioUrl: populated.audioUrl,
      createdAt: populated.createdAt
    });
    res.json({ message: populated });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to send message.' });
  }
});

app.get('/api/messages/:friendId', authenticate, async (req, res) => {
  try {
    const friendId = req.params.friendId;
    if (isUsingMemoryDb) {
      const messages = memoryDb.messages
        .filter(item => (item.sender === req.user.id && item.recipient === friendId) || (item.sender === friendId && item.recipient === req.user.id))
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
        .map(message => ({
          ...message,
          sender: getMemoryUserById(message.sender) ? { _id: message.sender, name: getMemoryUserById(message.sender).name, email: getMemoryUserById(message.sender).email } : { _id: message.sender, name: 'Unknown', email: '' }
        }));
      return res.json({ messages });
    }
    const messages = await Message.find({
      $or: [
        { sender: req.user.id, recipient: friendId },
        { sender: friendId, recipient: req.user.id }
      ]
    }).sort('createdAt').populate('sender', 'name email');
    res.json({ messages });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load messages.' });
  }
});

app.post('/api/voice/upload', authenticate, upload.single('voice'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Voice file upload required.' });
  const url = `/uploads/${req.file.filename}`;
  res.json({ audioUrl: url });
});

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Authentication required'));
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return next(new Error('Invalid token'));
    socket.userId = decoded.id;
    next();
  });
});

io.on('connection', socket => {
  socket.join(socket.userId.toString());
  console.log('Socket connected for user', socket.userId);

  socket.on('chat:send', async payload => {
    try {
      const { recipientId, text, audioUrl } = payload;
      const message = await Message.create({ sender: socket.userId, recipient: recipientId, text: text || '', audioUrl: audioUrl || '' });
      const populated = await message.populate('sender', 'name email');
      io.to(recipientId.toString()).emit('chat:message', {
        id: populated._id,
        sender: { id: populated.sender._id, name: populated.sender.name },
        recipientId,
        text: populated.text,
        audioUrl: populated.audioUrl,
        createdAt: populated.createdAt
      });
      socket.emit('chat:sent', {
        id: populated._id,
        recipientId,
        text: populated.text,
        audioUrl: populated.audioUrl,
        createdAt: populated.createdAt
      });
    } catch (err) {
      console.error('Socket send error', err);
      socket.emit('chat:error', { error: 'Unable to send chat message.' });
    }
  });
});

server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
