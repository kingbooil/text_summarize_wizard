import express from "express";
import mysql from "mysql2";
import bcrypt from "bcryptjs";
import session from "express-session";
import multer from "multer";
import fs from "fs";
import path from "path";
import pdf from "pdf-parse";
import OpenAI from "openai";
import dotenv from "dotenv";

dotenv.config();

const app = express();

// uploads 디렉터리 확인 및 생성
const uploadsDir = "uploads";
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const upload = multer({ dest: uploadsDir });
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// MySQL 연결 풀 사용 (연결이 닫히지 않도록)
const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 3307,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "1234",
  database: process.env.DB_NAME || "ai_summarizer",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// 연결 테스트
db.getConnection((err, connection) => {
  if (err) {
    console.error("❌ MySQL DB 연결 실패:", err.message);
    console.error("💡 MySQL 서버가 실행 중인지 확인하거나 .env 파일을 설정해주세요.");
    console.error("   환경 변수: DB_HOST, DB_USER, DB_PASSWORD, DB_NAME");
  } else {
    console.log("✅ MySQL DB 연결 성공!");
    connection.release(); // 연결 반환
  }
});

app.use(express.static("public"));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || "your-secret-key-change-in-production",
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false,
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24시간
  }
}));

// 로그인 상태 확인
app.get("/check-login", (req, res) => {
  res.json({ loggedIn: !!req.session.userId });
});

// 회원가입 처리
app.post("/signup", async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return res.status(400).send("모든 필드를 입력해주세요.");
  }

  // 중복 확인
  db.query("SELECT * FROM users WHERE username = ? OR email = ?", [username, email], async (err, results) => {
    if (err) return res.status(500).send("오류 발생");
    if (results.length > 0) return res.status(400).send("이미 존재하는 아이디 또는 이메일입니다.");

    // 비밀번호 암호화
    const hashedPassword = await bcrypt.hash(password, 10);

    // 사용자 생성
    db.query(
      "INSERT INTO users (username, email, password) VALUES (?, ?, ?)",
      [username, email, hashedPassword],
      (err, results) => {
        if (err) return res.status(500).send("회원가입 실패");
        res.redirect("/login.html");
      }
    );
  });
});

// 로그인 처리
app.post("/login", (req, res) => {
  const { username, password } = req.body;

  db.query("SELECT * FROM users WHERE username = ?", [username], async (err, results) => {
    if (err || results.length === 0) return res.status(400).send("아이디 또는 비밀번호가 잘못되었습니다.");
    
    const user = results[0];
    const isMatch = await bcrypt.compare(password, user.password);
    
    if (!isMatch) return res.status(400).send("아이디 또는 비밀번호가 잘못되었습니다.");
    
    req.session.userId = user.id;
    res.redirect("/home.html");
  });
});

// 로그아웃 처리
app.post("/logout", (req, res) => {
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

// 요약 처리
app.post("/summarize", upload.single("file"), async (req, res) => {
  if (!req.session.userId) return res.status(401).send("로그인 필요");

  if (!req.file) {
    return res.status(400).send("파일이 업로드되지 않았습니다.");
  }

  const { purpose = "일반", language = "ko" } = req.body;
  const originalFilePath = req.file.path; // 파일 읽기용 경로
  const ext = path.extname(req.file.originalname).toLowerCase();
  let text = "";

  try {
    if (ext === ".pdf") {
      const data = await pdf(fs.readFileSync(originalFilePath));
      text = data.text;
    } else if (ext === ".docx") {
      // DOCX 파일은 현재 지원하지 않습니다. 필요한 경우 mammoth 패키지 설치 필요
      return res.status(400).send("DOCX 파일은 현재 지원하지 않습니다. PDF 또는 TXT 파일을 사용해주세요.");
    } else if (ext === ".txt") {
      text = fs.readFileSync(originalFilePath, "utf8");
    } else {
      return res.status(400).send("지원하지 않는 파일 형식입니다.");
    }

    // 원문 텍스트 전체 저장 (나중에 인용 표시용)
    const fullText = text;
    const textForSummary = text.slice(0, 8000); // 요약용 텍스트 (더 많은 컨텍스트 제공)

    const summaryPrompt = `
다음 문서를 ${purpose}에 맞게 요약해주세요. ${language === "ko" ? "한국어" : "영어"}로 작성해주세요.

요구사항:
1. 요약 내용을 작성하세요.
2. 요약에서 가장 중요한 중심 문장들을 식별하여 표시하세요.
3. 각 중심 문장이나 주요 내용이 원문의 어느 부분에서 나왔는지 원문 인용을 제공하세요.

중요: 응답은 반드시 유효한 JSON 형식으로만 작성해주세요. 다른 설명 없이 JSON만 반환해주세요.

응답 형식:
{
  "summary": "요약 내용 전체",
  "keySentences": ["중심 문장 1", "중심 문장 2", ...],
  "citations": [
    {
      "sentence": "요약에서 인용된 문장",
      "originalText": "원문에서 해당하는 부분",
      "position": "원문에서의 대략적인 위치 설명"
    }
  ]
}

문서 내용:
${textForSummary}
    `;

    const startTime = Date.now();
    const completion = await openai.chat.completions.create({
      model: "gpt-4",
      messages: [{ role: "user", content: summaryPrompt }]
    });

    let summaryData;
    const responseText = completion.choices[0].message.content.trim();
    
    try {
      // JSON 코드 블록이 있는 경우 제거
      let jsonText = responseText;
      if (jsonText.includes('```json')) {
        jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      } else if (jsonText.includes('```')) {
        jsonText = jsonText.replace(/```\n?/g, '').trim();
      }
      
      summaryData = JSON.parse(jsonText);
      
      // 필수 필드 확인
      if (!summaryData.summary) {
        throw new Error("summary 필드가 없습니다");
      }
    } catch (parseError) {
      console.error("JSON 파싱 실패:", parseError);
      console.error("응답 내용:", responseText);
      
      // JSON 파싱 실패 시 기본 형식으로 처리
      // 응답에서 요약 부분만 추출 시도
      const rawSummary = responseText;
      summaryData = {
        summary: rawSummary,
        keySentences: [],
        citations: []
      };
    }

    const summary = summaryData.summary || completion.choices[0].message.content;
    const keySentences = summaryData.keySentences || [];
    const citations = summaryData.citations || [];
    const tokenUsage = completion.usage?.total_tokens || 0;

    // 파일 정보 저장
    const fileSize = req.file.size;
    const fileType = path.extname(req.file.originalname).toLowerCase();
    
    // 파일 경로 저장 (절대 경로, 500자 제한) - DB 저장용
    const absolutePath = path.resolve(originalFilePath);
    const filePath = absolutePath.length > 500 ? absolutePath.substring(0, 500) : absolutePath;
    
    // 파일명 길이 제한 (255자)
    const fileName = req.file.originalname.length > 255 
      ? req.file.originalname.substring(0, 255) 
      : req.file.originalname;
    
    console.log("파일 저장 시도:", {
      userId: req.session.userId,
      fileName: fileName,
      filePath: filePath,
      filePathLength: filePath.length,
      fileType: fileType,
      fileSize: fileSize
    });
    
    db.query(
      "INSERT INTO files (user_id, file_name, file_path, file_type, file_size) VALUES (?, ?, ?, ?, ?)",
      [req.session.userId, fileName, filePath, fileType, fileSize],
      (err, fileResults) => {
        console.log("파일 저장 쿼리 콜백 실행됨");
        if (err) {
          console.error("파일 저장 실패 - 상세 에러:", {
            code: err.code,
            errno: err.errno,
            sqlMessage: err.sqlMessage,
            sql: err.sql,
            sqlState: err.sqlState
          });
          
          // API 로그 저장 (실패)
          db.query(
            "INSERT INTO api_logs (user_id, action, request_payload, response_payload, token_usage) VALUES (?, ?, ?, ?, ?)",
            [
              req.session.userId,
              "summarize",
              JSON.stringify({ file_name: fileName, purpose, language }),
              JSON.stringify({ error: err.message || "파일 저장 실패", code: err.code }),
              tokenUsage
            ],
            (logErr) => {
              if (logErr) console.error("API 로그 저장 실패:", logErr);
            }
          );
          
          return res.status(500).send(`파일 저장 실패: ${err.message || err.sqlMessage || "알 수 없는 오류"}`);
        }
        
        console.log("파일 저장 성공, fileId:", fileResults.insertId);
        const fileId = fileResults.insertId;
        
        if (!fileId) {
          console.error("fileId가 없습니다!");
          return res.status(500).send("파일 저장 후 ID를 가져올 수 없습니다.");
        }
        
        console.log("요약 저장 시도, fileId:", fileId, "summary 길이:", summary.length);
        
        // 요약 저장
        db.query(
          "INSERT INTO summaries (user_id, file_id, summary) VALUES (?, ?, ?)",
          [req.session.userId, fileId, summary],
          (err, summaryResults) => {
            console.log("요약 저장 쿼리 콜백 실행됨");
            if (err) {
              console.error("요약 저장 실패 - 상세 에러:", {
                code: err.code,
                errno: err.errno,
                sqlMessage: err.sqlMessage,
                sql: err.sql,
                sqlState: err.sqlState
              });
              
              // API 로그 저장 (실패)
              db.query(
                "INSERT INTO api_logs (user_id, action, request_payload, response_payload, token_usage) VALUES (?, ?, ?, ?, ?)",
                [
                  req.session.userId,
                  "summarize",
                  JSON.stringify({ file_name: fileName, purpose, language }),
                  JSON.stringify({ error: err.message || "요약 저장 실패", code: err.code }),
                  tokenUsage
                ],
                (logErr) => {
                  if (logErr) console.error("API 로그 저장 실패:", logErr);
                }
              );
              
              return res.status(500).send(`요약 저장 실패: ${err.message || err.sqlMessage || "알 수 없는 오류"}`);
            }
            
            // API 로그 저장 (성공)
            const endTime = Date.now();
            db.query(
              "INSERT INTO api_logs (user_id, action, request_payload, response_payload, token_usage) VALUES (?, ?, ?, ?, ?)",
              [
                req.session.userId,
                "summarize",
                JSON.stringify({ 
                  file_name: fileName, 
                  file_type: fileType,
                  file_size: fileSize,
                  purpose, 
                  language 
                }),
                JSON.stringify({ 
                  success: true, 
                  summary_length: summary.length,
                  processing_time_ms: endTime - startTime
                }),
                tokenUsage
              ],
              (logErr) => {
                if (logErr) console.error("API 로그 저장 실패:", logErr);
              }
            );
            
            // 원문 텍스트와 인용 정보를 포함하여 응답
            res.json({ 
              summary,
              keySentences,
              citations,
              originalText: fullText
            });
          }
        );
      }
    );
  } catch (err) {
    console.error("요약 처리 오류:", err);
    
    // API 로그 저장 (에러)
    if (req.session.userId) {
      db.query(
        "INSERT INTO api_logs (user_id, action, request_payload, response_payload, token_usage) VALUES (?, ?, ?, ?, ?)",
        [
          req.session.userId,
          "summarize",
          JSON.stringify({ 
            file_name: req.file?.originalname || "unknown",
            error_type: err.name 
          }),
          JSON.stringify({ error: err.message }),
          0
        ],
        (logErr) => {
          if (logErr) console.error("API 로그 저장 실패:", logErr);
        }
      );
    }
    
    res.status(500).send("요약 처리 중 오류 발생: " + err.message);
  } finally {
    // 파일은 요약 완료 후에도 보관 (나중에 다운로드 가능하도록)
    // 필요시 일정 시간 후 자동 삭제 로직 추가 가능
  }
});

// 내 요약 조회
app.get("/my-summaries", (req, res) => {
  if (!req.session.userId) return res.status(401).send("로그인 필요");

  db.query(
    `SELECT s.id, s.summary, s.created_at, 
            f.file_name, f.file_type, f.file_size, f.uploaded_at, f.id as file_id
     FROM summaries s 
     JOIN files f ON s.file_id = f.id 
     WHERE s.user_id = ? 
     ORDER BY s.created_at DESC`,
    [req.session.userId],
    (err, results) => {
      if (err) {
        console.error("요약 조회 오류:", err);
        return res.status(500).send("오류 발생");
      }
      res.json(results);
    }
  );
});

// 개별 요약 조회
app.get("/summary/:id", (req, res) => {
  if (!req.session.userId) return res.status(401).send("로그인 필요");

  const summaryId = req.params.id;
  
  db.query(
    `SELECT s.id, s.summary, s.created_at, 
            f.file_name, f.file_type, f.file_size, f.uploaded_at, f.id as file_id
     FROM summaries s 
     JOIN files f ON s.file_id = f.id 
     WHERE s.id = ? AND s.user_id = ?`,
    [summaryId, req.session.userId],
    (err, results) => {
      if (err) {
        console.error("요약 조회 오류:", err);
        return res.status(500).send("오류 발생");
      }
      
      if (results.length === 0) {
        return res.status(404).send("요약을 찾을 수 없습니다.");
      }
      
      res.json(results[0]);
    }
  );
});

// 파일 다운로드
app.get("/download/:fileId", (req, res) => {
  if (!req.session.userId) return res.status(401).send("로그인 필요");

  const fileId = req.params.fileId;
  
  db.query(
    "SELECT file_path, file_name FROM files WHERE id = ? AND user_id = ?",
    [fileId, req.session.userId],
    (err, results) => {
      if (err) {
        console.error("파일 조회 오류:", err);
        return res.status(500).send("파일 조회 실패");
      }
      
      if (results.length === 0) {
        return res.status(404).send("파일을 찾을 수 없습니다.");
      }
      
      const file = results[0];
      // 파일 경로 (이미 절대 경로로 저장되어 있음)
      const filePath = file.file_path;
      
      if (!fs.existsSync(filePath)) {
        console.error("파일이 존재하지 않음:", filePath);
        return res.status(404).send("파일이 존재하지 않습니다.");
      }
      
      res.download(filePath, file.file_name, (downloadErr) => {
        if (downloadErr) {
          console.error("파일 다운로드 오류:", downloadErr);
          if (!res.headersSent) {
            res.status(500).send("파일 다운로드 실패");
          }
        }
      });
    }
  );
});

// API 사용 통계 조회
app.get("/api-stats", (req, res) => {
  if (!req.session.userId) return res.status(401).send("로그인 필요");

  db.query(
    `SELECT 
      COUNT(*) as total_requests,
      SUM(token_usage) as total_tokens,
      action,
      DATE(created_at) as date
     FROM api_logs 
     WHERE user_id = ? 
     GROUP BY action, DATE(created_at)
     ORDER BY date DESC, action`,
    [req.session.userId],
    (err, results) => {
      if (err) {
        console.error("통계 조회 오류:", err);
        return res.status(500).send("오류 발생");
      }
      res.json(results);
    }
  );
});

app.listen(3000, () => console.log("✅ 서버 실행 중: http://localhost:3000"));
