document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("uploadForm");
  if (!form) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const formData = new FormData(form);
    const file = formData.get("file");
    if (!file) {
      alert("파일을 선택해주세요!");
      return;
    }

    // 로딩 표시
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "요약 중...";

    try {
      const response = await fetch("/summarize", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || "요약 실패");
      }

      const data = await response.json();
      // 요약 데이터 전체를 저장 (요약, 중심 문장, 인용, 원문)
      sessionStorage.setItem("summary", data.summary);
      sessionStorage.setItem("keySentences", JSON.stringify(data.keySentences || []));
      sessionStorage.setItem("citations", JSON.stringify(data.citations || []));
      sessionStorage.setItem("originalText", data.originalText || "");

      // 결과 페이지로 이동
      window.location.href = "result.html";
    } catch (error) {
      console.error(error);
      alert("요약 중 오류가 발생했습니다: " + error.message);
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });
});
