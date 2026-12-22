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
    "./vendor/grok-character/src/character.js",
    "./vendor/grok-character/src/api.js"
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

  if (typeof window.GrokCharacter !== "function" || typeof window.GROK?.create !== "function") {
    console.error("The character renderer did not expose the upstream GROK API. Falling back to the orb.");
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
    speaking: "humming",
    waking: "waking",
    sleeping: "sleeping",
    loading: "loading",
    stopping: "powering-down",
    error: "alerting",
    excited: "excited",
    surprised: "surprised",
    suspicious: "suspicious",
    angry: "angry",
    drowsy: "drowsy",
    happy: "happy",
    curious: "curious",
    confused: "confused",
    bored: "bored",
    proud: "proud",
    shy: "shy",
    sad: "sad",
    laughing: "laughing",
    scared: "scared",
    playful: "playful",
    celebrate: "celebrate",
    orbit: "orbit",
    radar: "radar",
    progress: "progress",
    spawning: "spawning",
    humming: "humming",
    dictating: "dictating",
    writing: "writing",
    uploading: "uploading",
    notifying: "notifying",
    alerting: "alerting",
    dragging: "dragging",
    bouncing: "bouncing",
    "powering-down": "powering-down"
  });

  mount.dataset.visualRenderer = "character";
  mount.classList.add("scene-backdrop--character");

  const stage = document.createElement("div");
  stage.className = "character-stage";
  stage.dataset.state = "spawning";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.id = "companion-figure";
  svg.classList.add("character-stage__figure");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  stage.appendChild(svg);
  mount.appendChild(stage);

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const characterApi = window.GROK.create(svg, {
    mode: "hold",
    state: "spawning",
    shape: "blob",
    color: "black",
    scheme: "light",
    loginWrap: true,
    followPointer: true,
    reduceMotion: reducedMotion,
    sizePx: 320,
    autoTricks: true
  });
  const character = characterApi.bot;
  character.setEyeColor("#f3efe6");
  const fitCharacterToStage = () => {
    const available = Math.min(stage.clientWidth, stage.clientHeight);
    if (!available) return;
    character.setSize(Math.min(320, Math.max(160, available * 0.86)));
  };
  const stageResizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(fitCharacterToStage)
    : null;
  stageResizeObserver?.observe(stage);
  fitCharacterToStage();
  let configuredInk = "cosmic";
  let configuredShape = "blob";
  let configuredExpression = null;
  let latestRuntimeState = "idle";
  let configuredFollowPointer = !reducedMotion;
  let configuredAutoTricks = true;
  let configuredPaused = false;
  let configuredInkMode = "preset";
  let configuredInkFrom = "#ff8838";
  let configuredInkTo = "#0e74e0";
  let configuredInkAngle = 135;
  let configuredManualHold = false;
  let configuredPose = { turn: 17, tilt: -14, roll: 29 };
  let configuredOffset = { tx: 0, ty: 0, spin: 0 };
  let configuredTheme = window.__whisperaCharacterTheme === "dark" ? "dark" : "light";

  const boundedNumber = (value, fallback, min, max) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  };
  const hexColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || "") ? value : fallback;

  function createCosmicBodyVisual(target, reduceMotion) {
    const ns = "http://www.w3.org/2000/svg";
    const defs = target.svg.querySelector("defs");
    const clipPath = target.clipPath?.parentElement;
    const clipId = clipPath?.id;
    if (!defs || !clipId || !target.body || !target.group) {
      return null;
    }

    const uid = `jarvis-cosmic-${Math.random().toString(36).slice(2, 8)}`;
    clipPath.setAttribute("clipPathUnits", "userSpaceOnUse");
    const make = (tag, attrs = {}) => {
      const node = document.createElementNS(ns, tag);
      for (const [name, value] of Object.entries(attrs)) {
        node.setAttribute(name, value);
      }
      return node;
    };

    const bodyGradient = make("linearGradient", {
      id: `${uid}-body`,
      x1: "0",
      y1: "0.05",
      x2: "1",
      y2: "0.95",
      gradientUnits: "objectBoundingBox",
      gradientTransform: "rotate(18 0.5 0.5)"
    });
    [
      ["0", "#0b102b", "1"],
      ["0.14", "#30144f", "0.98"],
      ["0.28", "#741a78", "0.96"],
      ["0.43", "#1b3384", "0.98"],
      ["0.58", "#087982", "0.96"],
      ["0.72", "#25206d", "0.98"],
      ["0.86", "#71205f", "0.96"],
      ["1", "#070c24", "1"]
    ].forEach(([offset, color, opacity]) => {
      bodyGradient.appendChild(make("stop", {
        offset,
        "stop-color": color,
        "stop-opacity": opacity
      }));
    });

    const glowGradient = make("radialGradient", {
      id: `${uid}-glow`,
      cx: "0.34",
      cy: "0.22",
      r: "0.82",
      gradientUnits: "objectBoundingBox"
    });
    [
      ["0", "#d8f6ff", "0.25"],
      ["0.28", "#ec76d1", "0.14"],
      ["0.7", "#377dff", "0.045"],
      ["1", "#10204b", "0"]
    ].forEach(([offset, color, opacity]) => {
      glowGradient.appendChild(make("stop", {
        offset,
        "stop-color": color,
        "stop-opacity": opacity
      }));
    });

    const cloudSpecs = [
      ["#35e5db", "#2768d8", "82", "76", "104"],
      ["#ee4db7", "#6a2dce", "172", "65", "92"],
      ["#ffbd68", "#b92c9d", "70", "172", "76"],
      ["#42d5ff", "#4430b8", "190", "166", "88"],
      ["#8f6cff", "#0f547f", "116", "110", "74"]
    ];
    const cloudGradients = cloudSpecs.map(([inner, outer, cx, cy, radius], index) => {
      const gradient = make("radialGradient", {
        id: `${uid}-cloud-${index}`,
        cx,
        cy,
        r: radius,
        gradientUnits: "userSpaceOnUse"
      });
      gradient.append(
        make("stop", { offset: "0", "stop-color": inner, "stop-opacity": "0.42" }),
        make("stop", { offset: "0.42", "stop-color": outer, "stop-opacity": "0.17" }),
        make("stop", { offset: "1", "stop-color": outer, "stop-opacity": "0" })
      );
      return gradient;
    });
    const coreGradient = make("radialGradient", {
      id: `${uid}-core`,
      cx: "114",
      cy: "116",
      r: "72",
      gradientUnits: "userSpaceOnUse"
    });
    coreGradient.append(
      make("stop", { offset: "0", "stop-color": "#efffff", "stop-opacity": "0.5" }),
      make("stop", { offset: "0.22", "stop-color": "#73eaff", "stop-opacity": "0.22" }),
      make("stop", { offset: "0.62", "stop-color": "#c84fe7", "stop-opacity": "0.08" }),
      make("stop", { offset: "1", "stop-color": "#10204b", "stop-opacity": "0" })
    );
    defs.append(bodyGradient, glowGradient, coreGradient, ...cloudGradients);

    const cosmicFill = `url(#${bodyGradient.id})`;
    target.body.setAttribute("fill", cosmicFill);

    const glowBody = target.body.cloneNode(false);
    glowBody.setAttribute("fill", `url(#${glowGradient.id})`);
    glowBody.setAttribute("opacity", "0.52");
    glowBody.setAttribute("pointer-events", "none");

    const nebula = make("g", {
      "clip-path": `url(#${clipId})`,
      "pointer-events": "none",
      opacity: "0.92"
    });
    const clouds = [];
    cloudSpecs.forEach(([, , cx, cy, radius], index) => {
      const cloud = make("ellipse", {
        cx,
        cy,
        rx: Math.min(72, Number(radius) * 0.72).toFixed(2),
        ry: Math.min(24, Number(radius) * 0.24).toFixed(2),
        fill: `url(#${cloudGradients[index].id})`,
        opacity: index === 4 ? "0.7" : "0.86"
      });
      clouds.push(cloud);
      nebula.appendChild(cloud);
    });
    const coreGlow = make("ellipse", {
      cx: "114",
      cy: "116",
      rx: "48",
      ry: "58",
      fill: `url(#${coreGradient.id})`,
      opacity: "0.34"
    });
    nebula.appendChild(coreGlow);
    const overlay = make("g", {
      "clip-path": `url(#${clipId})`,
      "pointer-events": "none",
      opacity: "0.9"
    });
    const flare = make("ellipse", {
      cx: "114",
      cy: "114",
      rx: "76",
      ry: "22",
      fill: `url(#${glowGradient.id})`,
      opacity: "0.3",
      "pointer-events": "none"
    });
    overlay.appendChild(flare);

    const stars = make("g", {
      "clip-path": `url(#${clipId})`,
      "pointer-events": "none",
      opacity: "0.86"
    });
    const starColors = ["#fff7da", "#b9f6ff", "#ffd6f5", "#f3caff", "#d8fff4"];
    for (let index = 0; index < 140; index += 1) {
      const x = 18 + (((Math.sin((index + 1) * 12.9898) * 43758.5453) % 1 + 1) % 1) * 192;
      const y = 18 + (((Math.sin((index + 1) * 78.233) * 12345.6789) % 1 + 1) % 1) * 192;
      const radius = 0.2 + (((Math.sin((index + 1) * 39.3467) * 24634.6345) % 1 + 1) % 1) * 0.9;
      const star = make("circle", {
        cx: x.toFixed(2),
        cy: y.toFixed(2),
        r: radius.toFixed(2),
        fill: starColors[index % starColors.length],
        opacity: (0.16 + (index % 7) * 0.065).toFixed(2)
      });
      star.dataset.baseOpacity = star.getAttribute("opacity");
      star.dataset.phase = String(index * 0.73);
      stars.appendChild(star);
    }

    const sparkles = make("g", {
      "clip-path": `url(#${clipId})`,
      "pointer-events": "none",
      opacity: "0.72"
    });
    for (let index = 0; index < 5; index += 1) {
      const x = (index * 127.17 + 38.2) % 204 + 28;
      const y = (index * 71.43 + 52.7) % 184 + 28;
      const size = 1.7 + (index % 3) * 0.55;
      const sparkle = make("path", {
        d: `M${x.toFixed(2)} ${(y - size * 2.7).toFixed(2)} L${(x + size * 0.62).toFixed(2)} ${(y - size * 0.62).toFixed(2)} L${(x + size * 2.7).toFixed(2)} ${y.toFixed(2)} L${(x + size * 0.62).toFixed(2)} ${(y + size * 0.62).toFixed(2)} L${x.toFixed(2)} ${(y + size * 2.7).toFixed(2)} L${(x - size * 0.62).toFixed(2)} ${(y + size * 0.62).toFixed(2)} L${(x - size * 2.7).toFixed(2)} ${y.toFixed(2)} L${(x - size * 0.62).toFixed(2)} ${(y - size * 0.62).toFixed(2)} Z`,
        fill: starColors[(index + 1) % starColors.length],
        opacity: (0.34 + (index % 4) * 0.12).toFixed(2)
      });
      sparkle.dataset.baseOpacity = sparkle.getAttribute("opacity");
      sparkle.dataset.phase = String(1.3 + index * 0.91);
      sparkles.appendChild(sparkle);
    }

    const firstOverlay = target.group.children[1] || null;
    target.group.insertBefore(glowBody, firstOverlay);
    target.group.insertBefore(nebula, firstOverlay);
    target.group.insertBefore(overlay, firstOverlay);
    target.group.insertBefore(stars, firstOverlay);
    target.group.insertBefore(sparkles, firstOverlay);

    let enabled = true;
    let paused = false;
    let animationFrame = 0;

    const stopAnimation = () => {
      if (animationFrame) {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = 0;
      }
    };

    const startAnimation = () => {
      if (enabled && !paused && !animationFrame) {
        animationFrame = window.requestAnimationFrame(animate);
      }
    };

    const setEnabled = (next) => {
      enabled = Boolean(next);
      const display = enabled ? "" : "none";
      for (const layer of [glowBody, nebula, overlay, stars, sparkles]) {
        layer.style.display = display;
      }
      target.body.setAttribute("fill", enabled ? cosmicFill : "var(--fg, #000)");
      if (enabled) startAnimation();
      else stopAnimation();
    };

    const setPaused = (next) => {
      paused = Boolean(next);
      if (paused) stopAnimation();
      else startAnimation();
    };

    let lastVisualFrame = 0;
    let lastBodyPath = target.body.getAttribute("d");
    const startedAt = performance.now();
    const animate = (now) => {
      if (!enabled || paused) {
        animationFrame = 0;
        return;
      }
      animationFrame = window.requestAnimationFrame(animate);
      if (!reduceMotion && lastVisualFrame && now - lastVisualFrame < 33) {
        return;
      }
      lastVisualFrame = now;
      const elapsed = (now - startedAt) / 1000;
      if (enabled && target.body.getAttribute("fill") !== cosmicFill) {
        target.body.setAttribute("fill", cosmicFill);
      }
      if (target.body.getAttribute("d") !== lastBodyPath) {
        lastBodyPath = target.body.getAttribute("d");
        glowBody.setAttribute("d", lastBodyPath);
      }
      if (enabled && !reduceMotion) {
        bodyGradient.setAttribute("gradientTransform", `rotate(${(18 + elapsed * 13.5).toFixed(2)} 0.5 0.5)`);
        cloudGradients.forEach((gradient, index) => {
          gradient.setAttribute("gradientTransform", `rotate(${(elapsed * (7 + index * 2.2)).toFixed(2)} ${cloudSpecs[index][2]} ${cloudSpecs[index][3]}) translate(${(Math.sin(elapsed * (0.8 + index * 0.13)) * 8).toFixed(2)} ${(Math.cos(elapsed * (0.66 + index * 0.09)) * 5).toFixed(2)})`);
        });
        clouds.forEach((cloud, index) => {
          const pulse = 1 + Math.sin(elapsed * (0.92 + index * 0.11) + index) * 0.06;
          cloud.setAttribute("opacity", (0.62 + Math.sin(elapsed * 1.6 + index) * 0.08).toFixed(3));
          cloud.setAttribute("rx", (Math.min(72, Number(cloudSpecs[index][4]) * 0.72) * pulse).toFixed(2));
        });
        coreGlow.setAttribute("opacity", (0.24 + Math.sin(elapsed * 2.4) * 0.08).toFixed(3));
        coreGlow.setAttribute("rx", (44 + Math.sin(elapsed * 1.7) * 7).toFixed(2));
        coreGlow.setAttribute("ry", (54 + Math.cos(elapsed * 1.35) * 9).toFixed(2));
        flare.setAttribute("transform", `rotate(${(elapsed * -32).toFixed(2)} 114 114) scale(${(1 + Math.sin(elapsed * 3.1) * 0.18).toFixed(3)} 1)`);
        for (const star of [...stars.children, ...sparkles.children]) {
          const base = Number(star.dataset.baseOpacity || 0.5);
          const phase = Number(star.dataset.phase || 0);
          star.setAttribute("opacity", (base * (0.68 + 0.32 * Math.sin(elapsed * 4.2 + phase))).toFixed(3));
        }
      }
    };
    startAnimation();

    return {
      setEnabled,
      setPaused,
      destroy() {
        stopAnimation();
        glowBody.remove();
        nebula.remove();
        overlay.remove();
        stars.remove();
        sparkles.remove();
        bodyGradient.remove();
        glowGradient.remove();
        cloudGradients.forEach((gradient) => gradient.remove());
        coreGradient.remove();
        target.body.setAttribute("fill", "var(--fg, #000)");
      }
    };
  }

  const cosmicBodyVisual = createCosmicBodyVisual(character, reducedMotion);

  // The upstream playground wires pointer-following from its host page. The
  // native window has a draggable shell and several pointer-transparent layers,
  // so feed the engine a direct client-space target as a stable fallback.
  let pointerFollowEnabled = !reducedMotion;
  let lastPointerAt = 0;
  const handleGazePointerMove = (event) => {
    if (!pointerFollowEnabled) return;
    lastPointerAt = performance.now();
    const rect = svg.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    // The upstream pointer map is intentionally subtle for a small login
    // preview. Amplify the host target so the larger desktop character reads
    // as following the cursor without requiring a press or drag.
    character.setGazeTarget({
      x: centerX + (event.clientX - centerX) * 1.85,
      y: centerY + (event.clientY - centerY) * 1.85
    });
  };
  const clearGazePointer = () => {
    character.setGazeTarget(null);
  };
  const setPointerFollow = (enabled) => {
    pointerFollowEnabled = Boolean(enabled) && !reducedMotion;
    character.setFollowPointer(pointerFollowEnabled);
    if (!pointerFollowEnabled) {
      clearGazePointer();
    }
  };
  window.addEventListener("pointermove", handleGazePointerMove, { passive: true, capture: true });
  window.addEventListener("mousemove", handleGazePointerMove, { passive: true, capture: true });
  document.documentElement.addEventListener("pointerleave", clearGazePointer);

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
    if (!configuredExpression) latestRuntimeState = normalized;
    const nextState = stateMap[normalized] || "idle";
    const stateChanged = stage.dataset.state !== nextState;
    currentRawState = normalized;
    clearSettleTimer();

    character.setEmphasis(normalized === "speaking");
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

  function setCharacterSettings(next = {}) {
    configuredShape = typeof next.shape === "string" ? next.shape : configuredShape;
    configuredInk = typeof next.color === "string" ? next.color : configuredInk;
    configuredExpression = typeof next.expression === "string" && next.expression !== "runtime"
      ? next.expression
      : null;
    configuredFollowPointer = Boolean(next.followPointer ?? configuredFollowPointer);
    configuredAutoTricks = Boolean(next.autoTricks ?? configuredAutoTricks);
    configuredPaused = Boolean(next.paused ?? configuredPaused);
    configuredInkMode = next.inkMode === "linear" || next.inkMode === "radial" || next.inkMode === "preset"
      ? next.inkMode
      : configuredInkMode;
    configuredInkFrom = hexColor(next.inkFrom, configuredInkFrom);
    configuredInkTo = hexColor(next.inkTo, configuredInkTo);
    configuredInkAngle = boundedNumber(next.inkAngle, configuredInkAngle, 0, 360);
    configuredManualHold = Boolean(next.manualHold ?? configuredManualHold);
    const pose = next.pose && typeof next.pose === "object" ? next.pose : {};
    const offset = next.offset && typeof next.offset === "object" ? next.offset : {};
    configuredPose = {
      turn: boundedNumber(pose.turn, configuredPose.turn, -90, 90),
      tilt: boundedNumber(pose.tilt, configuredPose.tilt, -90, 90),
      roll: boundedNumber(pose.roll, configuredPose.roll, -90, 90)
    };
    configuredOffset = {
      tx: boundedNumber(offset.tx, configuredOffset.tx, -90, 90),
      ty: boundedNumber(offset.ty, configuredOffset.ty, -90, 90),
      spin: boundedNumber(offset.spin, configuredOffset.spin, -180, 180)
    };

    character.setAutoTricks(configuredAutoTricks);
    character.setPaused(configuredPaused);
    cosmicBodyVisual?.setPaused(configuredPaused);
    character.setShape(configuredShape);
    character.setPose(configuredPose);
    character.setManualOffset(configuredOffset);
    character.setManualHold(configuredManualHold);
    setPointerFollow(configuredFollowPointer && !configuredManualHold);

    if (configuredInk === "cosmic") {
      configuredInkMode = "preset";
      character.setInkGrad(null);
      character.setInk(null);
      character.setColor("black", configuredTheme);
      cosmicBodyVisual?.setEnabled(true);
    } else {
      cosmicBodyVisual?.setEnabled(false);
      character.setInkGrad(null);
      character.setInk(null);
      character.setColor(configuredInk === "cosmic" ? "black" : configuredInk, configuredTheme);
      if (configuredInkMode !== "preset") {
        character.setInkGrad({
          from: configuredInkFrom,
          to: configuredInkTo,
          angle: configuredInkAngle,
          radial: configuredInkMode === "radial"
        });
      }
    }

    applyState(configuredExpression || latestRuntimeState || currentRawState);
  }

  function runCharacterAction(action) {
    if (configuredPaused || configuredManualHold) return;
    if (action === "spin") character.spinOnce();
    if (action === "bounce") character.bounceOnce();
    if (action === "burst") character.burstOnce();
  }

  function handleCharacterTheme(event) {
    configuredTheme = event.detail?.theme === "dark" ? "dark" : "light";
    character.setInkGrad(null);
    character.setInk(null);
    character.setColor(configuredInk === "cosmic" ? "black" : configuredInk, configuredTheme);
    if (configuredInk === "cosmic") {
      configuredInkMode = "preset";
      cosmicBodyVisual?.setEnabled(true);
    } else {
      cosmicBodyVisual?.setEnabled(false);
      if (configuredInkMode !== "preset") {
        character.setInkGrad({
          from: configuredInkFrom,
          to: configuredInkTo,
          angle: configuredInkAngle,
          radial: configuredInkMode === "radial"
        });
      }
    }
  }

  function handleVisualState(event) {
    if (typeof event.detail?.mode === "string") latestRuntimeState = event.detail.mode;
    if (!configuredExpression && !configuredPaused && !configuredManualHold) applyState(event.detail?.mode);
    if (!configuredPaused && !configuredManualHold && event.detail?.effect === "spin") character.spinOnce();
    if (!configuredPaused && !configuredManualHold && event.detail?.effect === "bounce") character.bounceOnce();
    if (!configuredPaused && !configuredManualHold && event.detail?.effect === "burst") character.burstOnce();
  }

  const handleCharacterSettings = (event) => setCharacterSettings(event.detail || {});
  const handleCharacterAction = (event) => runCharacterAction(event.detail?.action);

  function handleVisibilityChange() {
    cosmicBodyVisual?.setPaused(document.hidden || configuredPaused);
    character.setPaused(document.hidden || configuredPaused);
  }

  let pointerRestoreState = null;
  let pointerMoved = false;

  function handlePointerDown(event) {
    if (event.button !== 0 || configuredPaused || configuredManualHold) return;
    pointerRestoreState = currentRawState;
    pointerMoved = false;
    stage.setPointerCapture?.(event.pointerId);
    applyState("dragging");
  }

  function handlePointerMove(event) {
    if (!stage.hasPointerCapture?.(event.pointerId)) return;
    pointerMoved = true;
  }

  function handlePointerUp(event) {
    if (!stage.hasPointerCapture?.(event.pointerId)) return;
    stage.releasePointerCapture?.(event.pointerId);
    const restoreState = pointerRestoreState || "idle";
    pointerRestoreState = null;
    if (!pointerMoved) {
      character.bounceOnce();
      character.setState("bouncing", { resetEyes: false });
      stage.dataset.state = "bouncing";
      settleTimer = window.setTimeout(() => applyState(restoreState), 650);
      return;
    }
    applyState(restoreState);
  }

  function cleanup() {
    clearSettleTimer();
    window.removeEventListener("whispera:orb-state", handleVisualState);
    window.removeEventListener("whispera:character-settings", handleCharacterSettings);
    window.removeEventListener("whispera:character-action", handleCharacterAction);
    window.removeEventListener("whispera:character-theme", handleCharacterTheme);
    window.removeEventListener("beforeunload", cleanup);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    stage.removeEventListener("pointerdown", handlePointerDown);
    stage.removeEventListener("pointermove", handlePointerMove);
    stage.removeEventListener("pointerup", handlePointerUp);
    stage.removeEventListener("pointercancel", handlePointerUp);
    window.removeEventListener("pointermove", handleGazePointerMove, true);
    window.removeEventListener("mousemove", handleGazePointerMove, true);
    document.documentElement.removeEventListener("pointerleave", clearGazePointer);
    stageResizeObserver?.disconnect();
    cosmicBodyVisual?.destroy();
    character.destroy();
  }

  window.addEventListener("whispera:orb-state", handleVisualState);
  window.addEventListener("whispera:character-settings", handleCharacterSettings);
  window.addEventListener("whispera:character-action", handleCharacterAction);
  window.addEventListener("whispera:character-theme", handleCharacterTheme);
  window.addEventListener("beforeunload", cleanup);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  stage.addEventListener("pointerdown", handlePointerDown);
  stage.addEventListener("pointermove", handlePointerMove);
  stage.addEventListener("pointerup", handlePointerUp);
  stage.addEventListener("pointercancel", handlePointerUp);

  settleTimer = window.setTimeout(() => {
    if (currentRawState === "spawning") {
      applyState(window.__whisperaVisualState?.mode || "idle");
    }
  }, 1000);

  window.__whisperaVisual = Object.freeze({
    getRenderer: () => "character",
    mount,
    destroy: cleanup,
    getState: () => character.snapshot(),
    setCharacterSettings,
    runCharacterAction,
    setPointerFollow,
    getPointerState: () => ({ enabled: pointerFollowEnabled, lastPointerAt })
  });
  setCharacterSettings(window.__whisperaCharacterSettings || {});
  window.dispatchEvent(new CustomEvent("whispera:visual-ready"));
})();
