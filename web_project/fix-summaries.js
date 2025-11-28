import mysql from "mysql2";
import dotenv from "dotenv";

dotenv.config();

const db = mysql.createConnection({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 3307,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "1234",
  database: process.env.DB_NAME || "ai_summarizer",
});

console.log("🔧 summaries 테이블 수정 중...\n");

db.connect((err) => {
  if (err) {
    console.error("❌ MySQL 연결 실패:", err.message);
    process.exit(1);
  }

  console.log("✅ MySQL 연결 성공!\n");

  // 기존 summaries 테이블 구조 확인
  db.query("DESCRIBE summaries", (err, columns) => {
    if (err) {
      console.error("❌ 테이블 확인 실패:", err.message);
      db.end();
      process.exit(1);
    }

    console.log("📋 현재 summaries 테이블 구조:");
    columns.forEach((col) => {
      console.log(`   - ${col.Field} (${col.Type})`);
    });

    const columnNames = columns.map((col) => col.Field);
    const hasFileId = columnNames.includes("file_id");

    if (!hasFileId) {
      console.log("\n⚠️  file_id 컬럼이 없습니다. 테이블을 재생성합니다...\n");

      // 기존 테이블 삭제 (데이터 손실 주의)
      db.query("DROP TABLE IF EXISTS summaries", (err) => {
        if (err) {
          console.error("❌ 테이블 삭제 실패:", err.message);
          db.end();
          process.exit(1);
        }
        console.log("   ✅ 기존 테이블 삭제 완료");

        // 새 테이블 생성
        db.query(
          `CREATE TABLE summaries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            file_id INT NOT NULL,
            summary TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
          )`,
          (err) => {
            if (err) {
              console.error("❌ 테이블 생성 실패:", err.message);
              db.end();
              process.exit(1);
            }
            console.log("   ✅ 새 테이블 생성 완료");

            // 확인
            db.query("DESCRIBE summaries", (err, newColumns) => {
              if (!err) {
                console.log("\n📋 수정된 summaries 테이블 구조:");
                newColumns.forEach((col) => {
                  console.log(`   - ${col.Field} (${col.Type})`);
                });
              }
              console.log("\n🎉 summaries 테이블 수정 완료!");
              db.end();
              process.exit(0);
            });
          }
        );
      });
    } else {
      console.log("\n✅ file_id 컬럼이 이미 존재합니다.");
      db.end();
      process.exit(0);
    }
  });
});


