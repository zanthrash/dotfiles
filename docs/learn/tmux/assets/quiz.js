// Shared quiz widget. Markup:
//   <div class="quiz" data-answer="b" data-why="explanation shown after answering">
//     <p class="q">Question?</p>
//     <button data-choice="a">…</button> <button data-choice="b">…</button> …
//     <p class="fb"></p>
//   </div>
//   <p class="score" data-quiz-score></p>   (optional running score)
// Immediate feedback; a wrong pick can be retried, but the first answer is what counts.
document.addEventListener("DOMContentLoaded", () => {
  const quizzes = [...document.querySelectorAll(".quiz")];
  const score = document.querySelector("[data-quiz-score]");
  let firstTryRight = 0, answered = 0;

  const update = () => {
    if (score) score.textContent = `First-try score: ${firstTryRight} / ${answered} answered (of ${quizzes.length})`;
  };

  quizzes.forEach((quiz) => {
    const answer = quiz.dataset.answer;
    const fb = quiz.querySelector(".fb");
    let tried = false;
    quiz.querySelectorAll("button[data-choice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const right = btn.dataset.choice === answer;
        if (!tried) { tried = true; answered++; if (right) firstTryRight++; update(); }
        btn.classList.add(right ? "right" : "wrong");
        fb.textContent = right ? `✓ ${quiz.dataset.why}` : "✗ Not quite. Think about the layers and try again.";
      });
    });
  });
  update();
});
