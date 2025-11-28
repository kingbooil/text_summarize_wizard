import mysql from "mysql2";
import dotenv from "dotenv";

dotenv.config();

// 먼저 데이터베이스 없이 연결
const db = mysql.createConnection({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 3307,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "1234",
  // database는 나중에 선택
});

console.log("🔍 데이터베이스 연결 확인 중...\n");

db.connect((err) => {
  if (err) {
    console.error("❌ 데이터베이스 연결 실패:", err.message);
    console.error("\n💡 해결 방법:");
    console.error("   1. MySQL 서버가 실행 중인지 확인");
    console.error("   2. 포트 번호가 3307인지 확인");
    console.error("   3. .env 파일의 설정이 올바른지 확인");
    process.exit(1);
  }

  console.log("✅ 데이터베이스 연결 성공!\n");

  // 데이터베이스 존재 확인
  db.query("SHOW DATABASES LIKE 'ai_summarizer'", (err, results) => {
    if (err) {
      console.error("❌ 데이터베이스 확인 실패:", err.message);
      process.exit(1);
    }

    if (results.length === 0) {
      console.log("⚠️  'ai_summarizer' 데이터베이스가 없습니다.");
      console.log("💡 init.sql 파일을 실행해주세요.\n");
      process.exit(1);
    }

    console.log("✅ 'ai_summarizer' 데이터베이스 존재 확인\n");

    // 테이블 확인
    db.query("USE ai_summarizer", (err) => {
      if (err) {
        console.error("❌ 데이터베이스 사용 실패:", err.message);
        process.exit(1);
      }

      db.query("SHOW TABLES", (err, tables) => {
        if (err) {
          console.error("❌ 테이블 확인 실패:", err.message);
          process.exit(1);
        }

        console.log("📊 테이블 목록:");
        if (tables.length === 0) {
          console.log("   ⚠️  테이블이 없습니다. init.sql을 실행해주세요.");
        } else {
          tables.forEach((table) => {
            console.log(`   ✅ ${Object.values(table)[0]}`);
          });
        }

        // 테이블별 구조 확인
        const tableNames = tables.map(t => Object.values(t)[0]);
        const requiredTables = ["users", "files", "summaries"];
        const missingTables = requiredTables.filter(t => !tableNames.includes(t));
        
        if (missingTables.length > 0) {
          console.log(`\n⚠️  누락된 테이블: ${missingTables.join(", ")}`);
          db.end();
          process.exit(1);
        }

        // users 테이블 구조 확인
        db.query("DESCRIBE users", (err, columns) => {
          if (!err) {
            console.log("\n📋 users 테이블 구조:");
            columns.forEach((col) => {
              console.log(`   - ${col.Field} (${col.Type})`);
            });
          }

          // files 테이블 구조 확인
          db.query("DESCRIBE files", (err, columns) => {
            if (!err) {
              console.log("\n📋 files 테이블 구조:");
              columns.forEach((col) => {
                console.log(`   - ${col.Field} (${col.Type})`);
              });
            }

            // summaries 테이블 구조 확인
            db.query("DESCRIBE summaries", (err, columns) => {
              if (!err) {
                console.log("\n📋 summaries 테이블 구조:");
                columns.forEach((col) => {
                  console.log(`   - ${col.Field} (${col.Type})`);
                });
              }

              // 데이터 개수 확인
              db.query("SELECT COUNT(*) as count FROM users", (err, results) => {
                if (!err) {
                  console.log(`\n👥 사용자 수: ${results[0].count}명`);
                }

                db.query("SELECT COUNT(*) as count FROM files", (err, results) => {
                  if (!err) {
                    console.log(`📁 파일 수: ${results[0].count}개`);
                  }

                  db.query("SELECT COUNT(*) as count FROM summaries", (err, results) => {
                    if (!err) {
                      console.log(`📝 요약 개수: ${results[0].count}개`);
                    }

                    console.log("\n✅ 모든 확인 완료! 데이터베이스가 정상적으로 설정되었습니다.");
                    db.end();
                    process.exit(0);
                  });
                });
              });
            });
          });
        }
      });
    });
  });
});

