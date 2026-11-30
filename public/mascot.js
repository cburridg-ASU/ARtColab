export function createMascot(root, initialMessage) {
  const dialogue = root?.querySelector("[data-mascot-text]");
  if (!root || !dialogue) throw new Error("The host mascot needs a dialogue element.");

  let intervalId = null;
  let hideTimeoutId = null;
  let leaveTimeoutId = null;
  const spokenMessages = new Set();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function speak(message) {
    const text = String(message || "").trim();
    if (!text || spokenMessages.has(text)) return;
    spokenMessages.add(text);
    window.clearInterval(intervalId);
    window.clearTimeout(hideTimeoutId);
    window.clearTimeout(leaveTimeoutId);
    root.classList.remove("is-leaving");
    dialogue.textContent = "";
    root.classList.add("is-visible");
    root.classList.add("is-speaking");
    root.setAttribute("aria-hidden", "false");

    function dismissAfterPause() {
      root.classList.remove("is-speaking");
      hideTimeoutId = window.setTimeout(() => {
        root.classList.add("is-leaving");
        leaveTimeoutId = window.setTimeout(() => {
          root.classList.remove("is-visible", "is-leaving");
          root.setAttribute("aria-hidden", "true");
        }, reducedMotion ? 0 : 1150);
      }, 2800);
    }

    if (reducedMotion) {
      dialogue.textContent = text;
      dismissAfterPause();
      return;
    }

    const characters = Array.from(text);
    let position = 0;
    intervalId = window.setInterval(() => {
      position += 1;
      dialogue.textContent = characters.slice(0, position).join("");
      if (position >= characters.length) {
        window.clearInterval(intervalId);
        dismissAfterPause();
      }
    }, 28);
  }

  root.setAttribute("aria-hidden", "true");
  speak(initialMessage);
  return { speak };
}
