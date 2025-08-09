import { useState, useEffect, useRef } from 'react';
import crypto from 'crypto-js';
import { v4 as uuidv4 } from 'uuid';

export default function Messenger() {
  const [userId, setUserId] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [activeChats, setActiveChats] = useState([]);
  const ws = useRef(null);
  
  // In-memory "база данных" (хранится только во время работы сервера)
  // В реальности на Vercel это будет сбрасываться после бездействия
  const db = {
    messages: [],
    users: {}
  };

  // Генерация ключа шифрования из userId
  const getEncryptionKey = () => {
    return crypto.SHA256(userId).toString(crypto.enc.Hex).substring(0, 32);
  };
  
  // Шифрование сообщения
  const encryptMessage = (text) => {
    return crypto.AES.encrypt(text, getEncryptionKey()).toString();
  };
  
  // Дешифрование сообщения
  const decryptMessage = (ciphertext) => {
    try {
      return crypto.AES.decrypt(ciphertext, getEncryptionKey()).toString(crypto.enc.Utf8);
    } catch {
      return "[encrypted message]";
    }
  };
  
  // Подключение к WebSocket
  useEffect(() => {
    if (!userId) {
      // Автоматическая генерация ID пользователя
      const newUserId = uuidv4();
      setUserId(newUserId);
      
      // Сохраняем "пользователя" в памяти
      if (typeof window === 'undefined') {
        // Серверная часть
        db.users[newUserId] = { id: newUserId };
      }
      return;
    }
    
    // Подключаемся к WebSocket
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws.current = new WebSocket(`${protocol}//${window.location.host}/api`);
    
    ws.current.onopen = () => {
      console.log('WebSocket connected');
      // Регистрируем пользователя на сервере
      ws.current.send(JSON.stringify({ 
        action: 'register', 
        userId 
      }));
    };
    
    ws.current.onmessage = (event) => {
      const { action, data } = JSON.parse(event.data);
      
      if (action === 'newMessage') {
        const decryptedContent = decryptMessage(data.encryptedContent);
        setMessages(prev => [...prev, {
          ...data,
          content: decryptedContent,
          isReceived: data.recipientId === userId
        }]);
        
        // Обновляем список чатов
        updateActiveChats();
      }
      
      if (action === 'chatHistory') {
        const decryptedMessages = data.map(msg => ({
          ...msg,
          content: decryptMessage(msg.encryptedContent),
          isReceived: msg.senderId !== userId
        }));
        setMessages(decryptedMessages);
      }
    };
    
    // Загрузка истории чатов
    updateActiveChats();
    
    return () => {
      if (ws.current) ws.current.close();
    };
  }, [userId, recipientId]);
  
  // Обновление списка активных чатов
  const updateActiveChats = () => {
    if (ws.current) {
      ws.current.send(JSON.stringify({
        action: 'getChats',
        userId
      }));
    }
  };
  
  // Отправка сообщения
  const sendMessage = () => {
    if (input.trim() && ws.current && recipientId) {
      const encryptedContent = encryptMessage(input);
      const tempId = Date.now();
      const chatId = [userId, recipientId].sort().join('-');
      
      // Оптимистичное обновление
      setMessages(prev => [...prev, {
        _id: tempId,
        senderId: userId,
        content: input,
        isReceived: false,
        isTemp: true,
        timestamp: new Date(),
        chatId
      }]);
      
      setInput('');
      
      // Отправка на сервер
      ws.current.send(JSON.stringify({
        action: 'sendMessage',
        data: {
          recipientId,
          encryptedContent,
          chatId
        }
      }));
    }
  };
  
  // Выбор чата
  const selectChat = (chatPartnerId) => {
    setRecipientId(chatPartnerId);
    if (ws.current) {
      ws.current.send(JSON.stringify({
        action: 'getChatHistory',
        userId,
        recipientId: chatPartnerId
      }));
    }
  };

  return (
    <div className="container">
      <h1>Zero Config Messenger</h1>
      
      <div className="user-info">
        <p>Your ID: <strong>{userId}</strong></p>
        <div className="chat-partners">
          <input
            type="text"
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
            placeholder="Enter recipient ID"
          />
          <button onClick={() => selectChat(recipientId)}>Start Chat</button>
        </div>
      </div>
      
      <div className="app-layout">
        <div className="sidebar">
          <h3>Active Chats</h3>
          {activeChats.map(chatPartnerId => (
            <div 
              key={chatPartnerId} 
              className={`chat-item ${recipientId === chatPartnerId ? 'active' : ''}`}
              onClick={() => selectChat(chatPartnerId)}
            >
              {chatPartnerId}
            </div>
          ))}
        </div>
        
        <div className="chat-container">
          {recipientId ? (
            <>
              <div className="messages">
                {messages
                  .filter(msg => msg.chatId === [userId, recipientId].sort().join('-'))
                  .map(msg => (
                    <div 
                      key={msg._id} 
                      className={`message ${msg.isReceived ? 'received' : 'sent'}`}
                    >
                      <div className="content">{msg.content}</div>
                      <div className="time">
                        {new Date(msg.timestamp).toLocaleTimeString()}
                      </div>
                      {msg.isTemp && <div className="status">Sending...</div>}
                    </div>
                  ))}
              </div>
              
              <div className="input-area">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
                  placeholder="Type a message..."
                />
                <button onClick={sendMessage}>Send</button>
              </div>
            </>
          ) : (
            <div className="no-chat-selected">
              <p>Select a chat or enter user ID to start messaging</p>
            </div>
          )}
        </div>
      </div>
      
      <style jsx>{`
        .container {
          max-width: 1200px;
          margin: 0 auto;
          padding: 20px;
          font-family: Arial, sans-serif;
        }
        .user-info {
          margin-bottom: 20px;
          padding: 15px;
          background: #f5f5f5;
          border-radius: 8px;
        }
        .chat-partners {
          display: flex;
          gap: 10px;
          margin-top: 10px;
        }
        .chat-partners input {
          flex-grow: 1;
          padding: 8px;
          border: 1px solid #ddd;
          border-radius: 4px;
        }
        .chat-partners button {
          padding: 8px 15px;
          background: #28a745;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
        }
        .app-layout {
          display: flex;
          height: 70vh;
          border: 1px solid #ddd;
          border-radius: 8px;
          overflow: hidden;
        }
        .sidebar {
          width: 250px;
          border-right: 1px solid #ddd;
          background: #f9f9f9;
          overflow-y: auto;
          padding: 10px;
        }
        .chat-item {
          padding: 10px;
          margin-bottom: 5px;
          cursor: pointer;
          border-radius: 4px;
        }
        .chat-item:hover {
          background: #e9ecef;
        }
        .chat-item.active {
          background: #007bff;
          color: white;
        }
        .chat-container {
          flex-grow: 1;
          display: flex;
          flex-direction: column;
        }
        .messages {
          flex-grow: 1;
          overflow-y: auto;
          padding: 15px;
          background: white;
        }
        .message {
          margin-bottom: 10px;
          padding: 8px 12px;
          border-radius: 8px;
          max-width: 70%;
          word-wrap: break-word;
        }
        .sent {
          background: #007bff;
          color: white;
          margin-left: auto;
        }
        .received {
          background: #e9ecef;
          margin-right: auto;
        }
        .time {
          font-size: 0.8em;
          opacity: 0.7;
          margin-top: 3px;
        }
        .status {
          font-size: 0.7em;
          font-style: italic;
        }
        .input-area {
          display: flex;
          padding: 15px;
          background: #fff;
          border-top: 1px solid #ddd;
        }
        .input-area input {
          flex-grow: 1;
          padding: 10px;
          border: 1px solid #ddd;
          border-radius: 4px;
          margin-right: 10px;
        }
        .input-area button {
          padding: 10px 20px;
          background: #007bff;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
        }
        .no-chat-selected {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-grow: 1;
          color: #6c757d;
        }
      `}</style>
    </div>
  );
}

// Серверная часть (обработка API и WebSocket)
export function getServerSideProps({ req, res }) {
  // Это сработает только при первом запуске сервера
  // В реальности на Vercel сервер перезапускается при бездействии
  const db = {
    messages: [],
    users: {},
    sockets: {}
  };

  if (req.headers.upgrade === 'websocket') {
    // Это эмуляция WebSocket для Vercel (в реальности нужно использовать Serverless WebSocket)
    const { WebSocketServer } = require('ws');
    const wss = new WebSocketServer({ noServer: true });
    
    wss.on('connection', (ws, userId) => {
      console.log(`User connected: ${userId}`);
      db.sockets[userId] = ws;
      db.users[userId] = db.users[userId] || { id: userId };
      
      ws.on('message', (message) => {
        try {
          const { action, data } = JSON.parse(message);
          
          if (action === 'register') {
            // Просто подтверждаем регистрацию
            ws.send(JSON.stringify({ action: 'registered', userId }));
          }
          
          if (action === 'sendMessage') {
            const { recipientId, encryptedContent, chatId } = data;
            const message = {
              _id: Date.now().toString(),
              senderId: userId,
              recipientId,
              encryptedContent,
              timestamp: new Date(),
              chatId
            };
            
            db.messages.push(message);
            
            // Отправляем получателю, если он онлайн
            if (db.sockets[recipientId]) {
              db.sockets[recipientId].send(JSON.stringify({
                action: 'newMessage',
                data: message
              }));
            }
          }
          
          if (action === 'getChatHistory') {
            const { userId, recipientId } = data;
            const chatId = [userId, recipientId].sort().join('-');
            const history = db.messages.filter(msg => msg.chatId === chatId);
            ws.send(JSON.stringify({
              action: 'chatHistory',
              data: history
            }));
          }
          
          if (action === 'getChats') {
            const { userId } = data;
            const partners = new Set();
            
            db.messages.forEach(msg => {
              if (msg.senderId === userId) partners.add(msg.recipientId);
              if (msg.recipientId === userId) partners.add(msg.senderId);
            });
            
            ws.send(JSON.stringify({
              action: 'chatList',
              data: Array.from(partners)
            }));
          }
        } catch (err) {
          console.error('Error handling message:', err);
        }
      });
      
      ws.on('close', () => {
        console.log(`User disconnected: ${userId}`);
        delete db.sockets[userId];
      });
    });
    
    // Эмуляция upgrade для WebSocket
    wss.handleUpgrade(req, req.socket, Buffer.alloc(0), (ws) => {
      const userId = req.url.split('?userId=')[1] || uuidv4();
      wss.emit('connection', ws, userId);
    });
    
    // Завершаем обработку запроса
    return { props: {} };
  }
  
  // Для обычных HTTP запросов
  return { props: {} };
  }
