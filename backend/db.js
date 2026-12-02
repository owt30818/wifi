const mysql = require('mysql2');
const dotenv = require('dotenv');

dotenv.config();

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 30, // Reduced from 50: 30 per worker * 2 workers = 60 total (safer)
  queueLimit: 0,
  charset: 'utf8mb4',
  connectTimeout: 10000 // 10 seconds timeout for new connections
});

module.exports = pool.promise();
