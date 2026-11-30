export function createMascot(root, initialMessage, observeElement = null) {
  const dialogue = root?.querySelector("[data-mascot-text]");
  if (!root || !dialogue) throw new Error("The host mascot needs a dialogue element.");

  let intervalId = null;
  let currentMessage = "";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function speak(message) {
    const text = String(message || "").trim();
    if (!text || text === currentMessage) return;
    window.clearInterval(intervalId);
    currentMessage = text;
    dialogue.textContent = "";
    root.classList.add("is-speaking");

    if (reducedMotion) {
      dialogue.textContent = text;
      root.classList.remove("is-speaking");
      return;
    }

    const characters = Array.from(text);
    let position = 0;
    intervalId = window.setInterval(() => {
      position += 1;
      dialogue.textContent = characters.slice(0, position).join("");
      if (position >= characters.length) {
        window.clearInterval(intervalId);
        root.classList.remove("is-speaking");
      }
    }, 28);
  }

  if (observeElement) {
    const observer = new MutationObserver(() => {
      if (root.closest(".ar-overlay")?.hidden) return;
      speak(observeElement.textContent);
    });
    observer.observe(observeElement, { childList: true, characterData: true, subtree: true });
  }

  speak(initialMessage);
  return { speak };
}
