import mysql from "mysql2";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();

// 데이터베이스 없이 연결
const db = mysql.createConnection({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 3307,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "1234",
});

console.log("🔧 데이터베이스 설정 시작...\n");

db.connect((err) => {
  if (err) {
    console.error("❌ MySQL 연결 실패:", err.message);
    process.exit(1);
  }

  console.log("✅ MySQL 연결 성공!\n");

  // init.sql 파일 읽기
  const sql = fs.readFileSync("init.sql", "utf8");
  
  // 쿼리를 개별적으로 실행
  console.log("📝 SQL 스크립트 실행 중...\n");
  
  // 1. 데이터베이스 생성
  db.query("CREATE DATABASE IF NOT EXISTS ai_summarizer", (err) => {
    if (err && err.code !== "ER_DB_CREATE_EXISTS") {
      console.error("   ❌ 데이터베이스 생성 실패:", err.message);
      db.end();
      process.exit(1);
    }
    console.log("   ✅ 데이터베이스 생성 완료");

    // 2. 데이터베이스 사용
    db.query("USE ai_summarizer", (err) => {
      if (err) {
        console.error("   ❌ 데이터베이스 사용 실패:", err.message);
        db.end();
        process.exit(1);
      }
      console.log("   ✅ 데이터베이스 선택 완료");

      // 3. users 테이블 생성
      db.query(`CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(255) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`, (err) => {
        if (err && err.code !== "ER_TABLE_EXISTS_ERROR") {
          console.error("   ❌ users 테이블 생성 실패:", err.message);
          db.end();
          process.exit(1);
        }
        console.log("   ✅ users 테이블 생성 완료");

        // 4. user_sessions 테이블 생성
        db.query(`CREATE TABLE IF NOT EXISTS user_sessions (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          token VARCHAR(255) NOT NULL UNIQUE,
          expires_at DATETIME NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`, (err) => {
          if (err && err.code !== "ER_TABLE_EXISTS_ERROR") {
            console.error("   ❌ user_sessions 테이블 생성 실패:", err.message);
            db.end();
            process.exit(1);
          }
          console.log("   ✅ user_sessions 테이블 생성 완료");

          // 5. files 테이블 생성
          db.query(`CREATE TABLE IF NOT EXISTS files (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(500) NOT NULL,
            file_type VARCHAR(100),
            file_size INT,
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          )`, (err) => {
            if (err && err.code !== "ER_TABLE_EXISTS_ERROR") {
              console.error("   ❌ files 테이블 생성 실패:", err.message);
              db.end();
              process.exit(1);
            }
            console.log("   ✅ files 테이블 생성 완료");

            // 6. summaries 테이블 생성
            db.query(`CREATE TABLE IF NOT EXISTS summaries (
              id INT AUTO_INCREMENT PRIMARY KEY,
              user_id INT NOT NULL,
              file_id INT NOT NULL,
              summary TEXT NOT NULL,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
              FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
            )`, (err) => {
              if (err && err.code !== "ER_TABLE_EXISTS_ERROR") {
                console.error("   ❌ summaries 테이블 생성 실패:", err.message);
                db.end();
                process.exit(1);
              }
              console.log("   ✅ summaries 테이블 생성 완료");

              // 7. api_logs 테이블 생성
              db.query(`CREATE TABLE IF NOT EXISTS api_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT,
                action VARCHAR(255) NOT NULL,
                request_payload TEXT,
                response_payload TEXT,
                token_usage INT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
              )`, (err) => {
                if (err && err.code !== "ER_TABLE_EXISTS_ERROR") {
                  console.error("   ❌ api_logs 테이블 생성 실패:", err.message);
                  db.end();
                  process.exit(1);
                }
                console.log("   ✅ api_logs 테이블 생성 완료");

                console.log("\n🔍 확인 중...\n");
                
                // 확인
                db.query("SHOW TABLES", (err, tables) => {
                  if (err) {
                    console.error("❌ 테이블 확인 실패:", err.message);
                    db.end();
                    process.exit(1);
                  }

                  if (tables.length === 0) {
                    console.log("⚠️  테이블이 생성되지 않았습니다.");
                  } else {
                    console.log("📊 생성된 테이블:");
                    tables.forEach((table) => {
                      console.log(`   ✅ ${Object.values(table)[0]}`);
                    });
                    console.log("\n🎉 모든 설정이 완료되었습니다!");
                  }
                  db.end();
                  process.exit(0);
                });
              });
            });
          });
        });
      });
    });
  });
});

