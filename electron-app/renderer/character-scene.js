(async function bootstrapCharacterScene() {
  const mount = document.getElementById("sceneBackdrop");
  if (!mount) {
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const renderer = params.get("visual") || "character";

  if (renderer === "orb") {
    mount.dataset.visualRenderer = "orb";
    void import("./scene.js").catch((error) => {
      console.error("Failed to load the fallback orb renderer.", error);
    });
    return;
  }

  const engineScripts = [
    "./vendor/grok-character/geometry-data.js",
    "./vendor/grok-character/src/math.js",
    "./vendor/grok-character/src/tables.js",
    "./vendor/grok-character/src/pose.js",
    "./vendor/grok-character/src/tricks.js",
    "./vendor/grok-character/src/fx.js",
    "./vendor/grok-character/src/eyes.js",
    "./vendor/grok-character/src/character.js"
  ];

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = false;
      script.addEventListener("load", resolve, { once: true });
      script.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
      document.head.appendChild(script);
    });
  }

  try {
    for (const src of engineScripts) {
      await loadScript(src);
    }
  } catch (error) {
    console.error("Failed to load the character renderer. Falling back to the orb.", error);
    mount.dataset.visualRenderer = "orb";
    void import("./scene.js");
    return;
  }

  if (typeof window.GrokCharacter !== "function") {
    console.error("The character renderer did not expose GrokCharacter. Falling back to the orb.");
    mount.dataset.visualRenderer = "orb";
    void import("./scene.js");
    return;
  }

  const stateMap = Object.freeze({
    idle: "idle",
    live: "idle",
    listening: "listening",
    receiving: "receiving",
    thinking: "thinking",
    searching: "searching",
    working: "working",
    sending: "sending",
    speaking: "dictating",
    waking: "waking",
    sleeping: "sleeping",
    loading: "loading",
    stopping: "powering-down",
    error: "alerting"
  });

  mount.dataset.visualRenderer = "character";
  mount.classList.add("scene-backdrop--character");

  const stage = document.createElement("div");
  stage.className = "character-stage";
  stage.dataset.state = "spawning";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("character-stage__figure");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  stage.appendChild(svg);
  mount.appendChild(stage);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const character = new window.GrokCharacter(svg, {
    mode: "hold",
    state: "spawning",
    shape: "blob",
    color: "black",
    scheme: "light",
    loginWrap: true,
    followPointer: false,
    reduceMotion: reducedMotion
  });
  character.setInk("#111111");
  character.setEyeColor("#f3efe6");

  let currentRawState = "spawning";
  let settleTimer = null;

  function clearSettleTimer() {
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
  }

  function applyState(rawState) {
    const normalized = rawState || "idle";
    const nextState = stateMap[normalized] || "idle";
    const stateChanged = stage.dataset.state !== nextState;
    currentRawState = normalized;
    clearSettleTimer();

    character.setEmphasis(nextState === "dictating");
    if (stateChanged) {
      character.setMode("hold");
      character.setState(nextState, { resetEyes: false });
    }
    stage.dataset.state = nextState;

    if (normalized === "waking") {
      settleTimer = window.setTimeout(() => {
        if (currentRawState === "waking") {
          applyState("listening");
        }
      }, 900);
    }
  }

  function handleVisualState(event) {
    applyState(event.detail?.mode);
  }

  function handleVisibilityChange() {
    character.setPaused(document.hidden);
  }

  function cleanup() {
    clearSettleTimer();
    window.removeEventListener("whispera:orb-state", handleVisualState);
    window.removeEventListener("beforeunload", cleanup);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    character.destroy();
  }

  window.addEventListener("whispera:orb-state", handleVisualState);
  window.addEventListener("beforeunload", cleanup);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  settleTimer = window.setTimeout(() => {
    if (currentRawState === "spawning") {
      applyState(window.__whisperaVisualState?.mode || "idle");
    }
  }, 1000);

  window.__whisperaVisual = Object.freeze({
    getRenderer: () => "character",
    getState: () => character.snapshot()
  });
})();
