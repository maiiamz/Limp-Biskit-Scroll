import './style.css';
console.log("poster-scroll. Rollin' — póster por capas + canción controlada por scroll + puntuación.");

// Modo desarrollo: true = se ve el panel de datos, false = versión final
const DEBUG = false;

//---------Obtener referencias a los elementos del DOM---------
const speedRawContainer = document.getElementById("speed-raw");
const speedSmoothContainer = document.getElementById("speed-smooth");
const speedAverageContainer = document.getElementById("speed-average");
const speedRateContainer = document.getElementById("speed-rate");
const gameStateContainer = document.getElementById("game-state");
const inputSourceContainer = document.getElementById("input-source");
const audioRateContainer = document.getElementById("audio-rate");
const songTimeContainer = document.getElementById("song-time");
const liveAccuracyContainer = document.getElementById("live-accuracy");

const poster = document.getElementById("poster");
const scrollHint = document.getElementById("scroll-hint");

const introScreen = document.getElementById("intro-screen");
const endScreen = document.getElementById("end-screen");
const startButton = document.getElementById("start-button");
const restartButton = document.getElementById("restart-button");

const scoreGradeContainer = document.getElementById("score-grade");
const scorePercentContainer = document.getElementById("score-percent");
const scoreMessageContainer = document.getElementById("score-message");
const statAverageContainer = document.getElementById("stat-average");
const statZoneContainer = document.getElementById("stat-zone");
const statStreakContainer = document.getElementById("stat-streak");

const scroller = document.getElementById("scroller");
const scrollerGrip = document.getElementById("scroller-grip");

// Interfaz: estado y progreso de la canción
const statusDot = document.getElementById("status-dot");
const statusLabel = document.getElementById("status-label");
const trackProgress = document.getElementById("track-progress");
const trackTime = document.getElementById("track-time");

document.body.classList.toggle("is-debug", DEBUG);
// -------------------------------------------------------------------------



//---------Capas del póster---------
const LAYERS = [
  { src: "/img/fondo.png", x: 0, y: 0,  amplitude: 2, frequency: 0.6, offset: 0.0, scale: 1.08 },
  { src: "/img/texto.png", x: 0, y: 0,  amplitude: 1, frequency: 1.5, offset: 0.5, scale: 1.0 },
  { src: "/img/limp.png",  x: 6, y: 10, amplitude: 2, frequency: 1.0, offset: 1.0, scale: 1.0 },
];

const POSTER = {
  speed: 2.2, // qué tan rápido avanza la ola a velocidad normal
  shake: 2 // cuántos píxeles tiembla el póster
};

const posterLayers = [];
let posterPhase = 0; // "manivela" del póster: solo avanza cuando la canción suena

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// -------------------------------------------------------------------------



//---------Definición de variables y constantes---------
const TARGET_SPEED = 1500;      // px/s que cuentan como velocidad "normal" (1.0×) para trackpad, barra y dedo
const TRACKPAD_MULTIPLIER = 0.4; // ← TRACKPAD: menos = hay que mover más los dedos (más difícil llegar a la velocidad máxima)
const TOUCH_MULTIPLIER = 2;     // el dedo mueve menos píxeles que la rueda: esto lo compensa
const DRAG_MULTIPLIER = 3;      // arrastrar la barra con el mouse mueve menos píxeles que la rueda: esto lo compensa
const GRIP_SPEED = 0.15;        // qué tan rápido se mueven las estrías de la barra (solo visual)
const AVERAGE_WINDOW = 2;       // segundos que usa el promedio para calibrar

// Rueda de mouse con "clics"
const WHEEL = {
  clicksPerSecond: 5,           // clics por segundo que cuentan como velocidad normal (1.0×) → más bajo = cada clic vale más
  notchThreshold: 40,           // respaldo: solo se usa si el navegador no da información para distinguir mouse de trackpad
  trackpadMemory: 250           // ms: después de detectar el trackpad, todo lo que llegue en este tiempo también cuenta como trackpad
};
const NOTCH_PX = TARGET_SPEED / WHEEL.clicksPerSecond;   // cuánto vale cada clic (se calcula solo)

// Volante de inercia: cuánta fricción tiene (más bajo = más inercia, la velocidad se sostiene más entre empujones)
const INERTIA = {
  notch: 1.9,                   // rueda con clics: reacciona rápido sin brincar entre clics
  trackpad: 2.5,                // trackpad: inercia media, menos nervioso
  smooth: 5                     // barra y dedo: menos inercia, responden más rápido
};

// Límite de aceleración: cuánto puede SUBIR la velocidad por segundo (en "veces la normal")
// 1.2 = de ×0 a ×1.2 en un segundo como máximo. Frenar no tiene límite.
const ACCELERATION = {
  notch: 3.5,                   // rueda con clics: arranca rápido
  trackpad: 1,                  // ← TRACKPAD: más bajo = tarda más en acelerar (0.6 ≈ casi 2 segundos para llegar a 1.0×)
  smooth: 3                     // barra y dedo
};

// Asistencia cerca de la velocidad correcta (como un imán hacia 1.0×), separada por tipo de entrada
//   zone     → a qué distancia de 1.0× empieza a ayudar (0.2 = entre 0.8× y 1.2×)
//   strength → cuánto ayuda: 0 = nada, 1 = te pega a 1.0× por completo
const ASSIST = {
  notch:    { zone: 0.2,  strength: 0.65 },        // rueda con clics: más ayuda
  trackpad: { zone: 0.2,  strength: 0.00000001 },  // ← TRACKPAD: prácticamente sin ayuda
  smooth:   { zone: 0.15, strength: 0.5 }          // barra y dedo
};

const AUDIO = {
  src: "/rollin.mp3",           // archivo dentro de public/
  minRate: 0.25,                // por debajo de esto la canción se pausa
  maxRate: 3                    // tope de velocidad para que no se distorsione
};

// Puntuación
//   perfect   → dentro de esta distancia de 1.0× el momento vale 100%
//   tolerance → a esta distancia de 1.0× el momento ya vale 0% (entre ambos baja poco a poco)
//   zone      → qué cuenta como "en la zona" para las estadísticas
const SCORE = {
  perfect: 0.1,
  tolerance: 0.5,
  zone: 0.1,
  countUpDuration: 1.2          // segundos que tarda el porcentaje en "contar" al aparecer
};

// Calificaciones, de la más alta a la más baja
const GRADES = [
  { min: 95, grade: "S", message: "Perfect pitch. The record never skipped." },
  { min: 85, grade: "A", message: "Locked in. Almost studio speed." },
  { min: 70, grade: "B", message: "Close enough to dance to." },
  { min: 50, grade: "C", message: "A little wobbly, but it's still the song." },
  { min: 0,  grade: "D", message: "The record had a rough night." }
];

let pendingDelta = 0;           // píxeles de scroll acumulados desde el último cuadro
let rawSpeed = 0;               // velocidad de este cuadro, sin suavizar (px/s)
let smoothSpeed = 0;            // velocidad del volante (px/s) → esta es la que manda en todo
let speedRate = 0;              // velocidad final en "veces la normal" (1.0 = perfecto), ya con asistencia

// Tipo de entrada actual: decide la fricción, la aceleración y la asistencia
//   "notch" = rueda con clics, "trackpad" = trackpad, "smooth" = barra y dedo
let inputKind = "smooth";
let lastTrackpadTime = -Infinity;   // cuándo se detectó el trackpad por última vez (para la "memoria")

// Estados del juego: "intro" → "playing" → "finished"
let gameState = "intro";
let lastInput = "—";            // última forma de entrada usada (solo para el panel)

let lastTime = performance.now();
let lastTouchY = null;
let dragLastY = null;           // posición anterior del mouse mientras se arrastra la barra
let gripOffset = 0;             // desplazamiento visual de las estrías de la barra

const speedHistory = [];        // muestras recientes para el promedio de calibración
// -------------------------------------------------------------------------



//--------Creación del póster---------
function createPoster() {
  LAYERS.forEach((config, index) => {
    const img = document.createElement("img");
    img.className = "poster__layer";
    img.src = config.src;
    img.alt = "";
    img.draggable = false;
    img.style.zIndex = index;// de atrás hacia adelante

    // La primera capa (el fondo) define la proporción del póster
    if (index === 0) {
      img.addEventListener("load", () => {
        const ratio = img.naturalWidth / img.naturalHeight;
        poster.style.setProperty("--poster-ratio", `${img.naturalWidth} / ${img.naturalHeight}`);
        poster.style.setProperty("--poster-ratio-number", ratio.toFixed(4));
      });
    }

    // Si un archivo no existe, avisa en la consola y el resto sigue funcionando
    img.addEventListener("error", () => {
      console.warn(`No se encontró la capa "${config.src}". Revisa el nombre en LAYERS y que esté dentro de public/.`);
      img.remove();
    });

    poster.appendChild(img);
    posterLayers.push({ el: img, x: 0, y: 0, ...config });   // x e y valen 0 si no se escriben
  });

  updatePoster();   // posición inicial
}

// Cada capa: su posición fija (x, y) + su ola de arriba/abajo. La ola solo avanza cuando la canción suena.
function updatePoster() {
  posterLayers.forEach((layer) => {
    const wave = Math.sin(posterPhase * layer.frequency + layer.offset) * layer.amplitude;
    const x = layer.x;
    const y = layer.y + wave;

    layer.el.style.transform = `translate3d(${x.toFixed(3)}%, ${y.toFixed(3)}%, 0) scale(${layer.scale})`;
  });
}

function advancePoster(dt) {
  // Velocidad que suena × tiempo: sin sonido no avanza (el póster se congela)
  posterPhase += getHeardRate() * POSTER.speed * dt;
  updatePoster();
}
// -------------------------------------------------------------------------



//---------Audio---------
const audio = new Audio(AUDIO.src);
audio.preload = "auto";

// El tono cambia con la velocidad (como un disco). Cada navegador usa su propio nombre:
audio.preservesPitch = false;
audio.mozPreservesPitch = false;
audio.webkitPreservesPitch = false;

// Cuando la canción termina: se bloquea el scroll, se calcula y se muestra la puntuación
audio.addEventListener("ended", () => {
  gameState = "finished";
  pendingDelta = 0;
  smoothSpeed = 0;
  speedRate = 0;
  dragLastY = null;
  scroller.classList.remove("is-dragging");
  scrollHint.classList.remove("is-visible");

  showResults(getResults());
});

// Velocidad que realmente suena (lo que mide la puntuación y lo que mueve el póster)
function getHeardRate() {
  if (gameState !== "playing") return 0;
  if (speedRate < AUDIO.minRate) return 0;            // pausada = velocidad 0
  return Math.min(speedRate, AUDIO.maxRate);          // por encima del tope suena al tope
}

function updateAudio() {
  if (gameState !== "playing") return;

  if (speedRate >= AUDIO.minRate) {
    // Velocidad suficiente: la canción suena a la velocidad del scroll
    audio.playbackRate = Math.min(speedRate, AUDIO.maxRate);
    if (audio.paused) audio.play().catch(() => {});
  } else if (!audio.paused) {
    // Muy lento o detenido: pausa
    audio.pause();
  }

  // "Keep rollin' ↓" solo aparece cuando la canción está en pausa
  scrollHint.classList.toggle("is-visible", audio.paused);
}
// -------------------------------------------------------------------------



//---------Interfaz: estado, progreso, energía y temblor---------
// No es un medidor de velocidad: solo dice en qué estado está, cuánto de la canción ya sonó,
// y hace que el póster tiemble y brille más mientras más fuerte suena.
function updateHud() {
  // Estado
  let status = "STANDBY";
  let statusClass = "";

  if (gameState === "playing") {
    if (audio.paused) {
      status = "PAUSED";
      statusClass = "is-paused";
    } else {
      status = "PLAYING";
      statusClass = "is-playing";
    }
  } else if (gameState === "finished") {
    status = "COMPLETE";
    statusClass = "is-complete";
  }

  if (statusLabel.innerText !== status) {
    statusLabel.innerText = status;
    statusDot.className = `status-dot ${statusClass}`;
  }

  // Progreso de la canción
  const progress = isFinite(audio.duration) && audio.duration > 0
    ? (audio.currentTime / audio.duration) * 100
    : 0;

  trackProgress.style.width = `${progress.toFixed(2)}%`;
  trackTime.innerText = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;

  // Energía: 0 = en silencio, 1 = sonando a 2× o más
  const energy = Math.min(getHeardRate(), 2) / 2;
  const root = document.documentElement.style;
  root.setProperty("--energy", energy.toFixed(3));

  // Temblor del póster (aleatorio en cada cuadro, más fuerte con más energía)
  if (!reduceMotion && energy > 0) {
    const amount = POSTER.shake * energy;
    root.setProperty("--shake-x", `${((Math.random() - 0.5) * amount).toFixed(2)}px`);
    root.setProperty("--shake-y", `${((Math.random() - 0.5) * amount).toFixed(2)}px`);
  } else {
    root.setProperty("--shake-x", "0px");
    root.setProperty("--shake-y", "0px");
  }
}
// -------------------------------------------------------------------------



//---------Puntuación---------
function createEmptyScore() {
  return {
    started: false,             // empieza a medir la primera vez que suena la canción
    totalTime: 0,               // segundos medidos
    accuracySum: 0,             // suma de (precisión × tiempo)
    rateSum: 0,                 // suma de (velocidad × tiempo) → para la velocidad promedio
    zoneTime: 0,                // segundos dentro de la zona
    currentStreak: 0,           // racha actual dentro de la zona (segundos)
    bestStreak: 0               // mejor racha (segundos)
  };
}

let score = createEmptyScore();

// Cuánto vale un momento según qué tan lejos está de 1.0×
function getAccuracy(rate) {
  const distance = Math.abs(rate - 1);

  if (distance <= SCORE.perfect) return 1;                         // zona perfecta: 100%
  if (distance >= SCORE.tolerance) return 0;                       // demasiado lejos: 0%

  return 1 - (distance - SCORE.perfect) / (SCORE.tolerance - SCORE.perfect);  // en medio: baja poco a poco
}

function updateScore(dt) {
  if (gameState !== "playing") return;

  // No se mide hasta que la canción suena por primera vez (el primer segundo de reacción no castiga)
  if (!score.started) {
    if (audio.paused) return;
    score.started = true;
  }

  const rate = getHeardRate();
  const accuracy = getAccuracy(rate);

  // Cada momento pesa lo que duró (justo a 60 o 120 cuadros por segundo; los altos también cuentan)
  score.totalTime += dt;
  score.accuracySum += accuracy * dt;
  score.rateSum += rate * dt;

  // Zona y rachas
  if (Math.abs(rate - 1) <= SCORE.zone) {
    score.zoneTime += dt;
    score.currentStreak += dt;
    score.bestStreak = Math.max(score.bestStreak, score.currentStreak);
  } else {
    score.currentStreak = 0;
  }
}

function getResults() {
  const time = score.totalTime || 1;          // evita dividir entre 0

  const accuracy = (score.accuracySum / time) * 100;
  const gradeInfo = GRADES.find((g) => accuracy >= g.min);

  return {
    accuracy,
    grade: gradeInfo.grade,
    message: gradeInfo.message,
    averageRate: score.rateSum / time,
    zonePercent: (score.zoneTime / time) * 100,
    bestStreak: score.bestStreak
  };
}

function showResults(results) {
  // Calificación con su color
  scoreGradeContainer.innerText = results.grade;
  scoreGradeContainer.className = `score__grade score__grade--${results.grade.toLowerCase()}`;

  scoreMessageContainer.innerText = results.message;
  statAverageContainer.innerText = `${results.averageRate.toFixed(2)}×`;
  statZoneContainer.innerText = `${results.zonePercent.toFixed(0)}%`;
  statStreakContainer.innerText = formatTime(results.bestStreak);

  endScreen.classList.remove("is-hidden");

  // El porcentaje "cuenta" de 0 al resultado
  const startTime = performance.now();

  function countUp(now) {
    const progress = Math.min(1, (now - startTime) / (SCORE.countUpDuration * 1000));
    const eased = 1 - Math.pow(1 - progress, 3);              // arranca rápido y frena al final
    scorePercentContainer.innerText = (results.accuracy * eased).toFixed(0);

    if (progress < 1) requestAnimationFrame(countUp);
  }

  requestAnimationFrame(countUp);
}
// -------------------------------------------------------------------------



//---------Inicio y reinicio---------
startButton.addEventListener("click", () => {
  // Este play() dentro del clic es el que "desbloquea" el audio en el navegador.
  // Se pausa de inmediato: de aquí en adelante el scroll decide cuándo suena.
  audio.play()
    .then(() => {
      audio.pause();
      audio.currentTime = 0;
    })
    .catch((error) => console.warn("No se pudo desbloquear el audio:", error));

  gameState = "playing";
  introScreen.classList.add("is-hidden");
});

restartButton.addEventListener("click", () => {
  // Todo regresa al principio (el audio ya está desbloqueado, no hace falta la pantalla de inicio)
  audio.pause();
  audio.currentTime = 0;
  audio.playbackRate = 1;

  pendingDelta = 0;
  smoothSpeed = 0;
  speedRate = 0;
  speedHistory.length = 0;
  score = createEmptyScore();

  gameState = "playing";
  endScreen.classList.add("is-hidden");
});
// -------------------------------------------------------------------------



// Entrada: rueda del mouse / trackpad ---------------------------------------------------------------
// ¿Viene de un trackpad o de un mouse con clics? Se revisan varias pistas, en orden:
//   1. Firefox: el mouse manda "líneas" (deltaMode 1)                         → mouse
//   2. Mac (Chrome/Safari): en trackpad, wheelDeltaY = -3 × deltaY exacto     → trackpad
//   3. Windows (Chrome/Edge): un mouse SIEMPRE manda múltiplos de 120
//      en wheelDeltaY; los touchpads mandan valores sueltos (60, 37, 15...)  → si no es múltiplo de 120, trackpad
//   4. "Memoria": si hace menos de 250 ms hubo trackpad, sigue siendo trackpad
//      (evita que un evento suelto del gesto se confunda con un clic)
function isTrackpadEvent(event, now) {
  if (event.deltaMode === 1) return false;                         // 1. líneas = mouse (Firefox)

  let isTrackpad;

  if (event.wheelDeltaY) {
    if (event.wheelDeltaY === -3 * event.deltaY) {
      isTrackpad = true;                                           // 2. trackpad de Mac
    } else {
      isTrackpad = event.wheelDeltaY % 120 !== 0;                  // 3. Windows: no múltiplo de 120 = touchpad
    }
  } else {
    isTrackpad = Math.abs(event.deltaY) < WHEEL.notchThreshold;    // respaldo si el navegador no da wheelDeltaY
  }

  // 4. Memoria del trackpad
  if (!isTrackpad && now - lastTrackpadTime < WHEEL.trackpadMemory) {
    isTrackpad = true;
  }

  if (isTrackpad) lastTrackpadTime = now;
  return isTrackpad;
}

window.addEventListener("wheel", (event) => {
  event.preventDefault();       // la página no se mueve
  if (gameState !== "playing") return;   // solo cuenta mientras se juega
  if (event.deltaY <= 0) return;         // solo hacia abajo: hacia arriba se ignora

  const now = performance.now();
  const rawInfo = `(Δ${event.deltaY.toFixed(0)} / w${event.wheelDeltaY ?? "—"})`;   // valores crudos para el panel

  if (!isTrackpadEvent(event, now)) {
    // Rueda con clics: se cuentan CLICS, no píxeles (así todos los mouses y navegadores valen igual)
    const clicks = event.deltaMode === 1
      ? Math.max(1, Math.round(event.deltaY / 3))     // en "líneas": normalmente 3 líneas por clic
      : Math.max(1, Math.round(event.deltaY / 100));  // en píxeles: normalmente ~100 px por clic

    pendingDelta += clicks * NOTCH_PX;
    inputKind = "notch";
    lastInput = `rueda (clics) ${rawInfo}`;
  } else {
    // Trackpad: movimiento continuo en píxeles
    let delta = event.deltaY;
    if (event.deltaMode === 2) delta *= window.innerHeight;   // páginas → px (muy raro)

    pendingDelta += delta * TRACKPAD_MULTIPLIER;
    inputKind = "trackpad";
    lastInput = `trackpad ${rawInfo}`;
  }
}, { passive: false });                                        // passive: false es necesario para poder usar preventDefault
// -------------------------------------------------------------------------



// Entrada: barra lateral (arrastrar hacia abajo) ---------------------------------------------------------------
// Funciona como una rueda física: arrastras hacia abajo, sueltas, vuelves arriba y arrastras otra vez.
scroller.addEventListener("pointerdown", (event) => {
  if (gameState !== "playing") return;

  event.preventDefault();
  dragLastY = event.clientY;
  scroller.setPointerCapture(event.pointerId);   // sigue el arrastre aunque el mouse salga de la barra
  scroller.classList.add("is-dragging");
});

scroller.addEventListener("pointermove", (event) => {
  if (dragLastY === null || gameState !== "playing") return;

  const delta = event.clientY - dragLastY;       // arrastrar hacia abajo = positivo (como una barra de scroll)
  dragLastY = event.clientY;

  if (delta > 0) {                               // solo hacia abajo
    pendingDelta += delta * DRAG_MULTIPLIER;
    inputKind = "smooth";
    lastInput = "barra";
  }
});

function endDrag() {
  dragLastY = null;
  scroller.classList.remove("is-dragging");
}

scroller.addEventListener("pointerup", endDrag);
scroller.addEventListener("pointercancel", endDrag);
// -------------------------------------------------------------------------



// Entrada: dedo en pantallas táctiles ---------------------------------------------------------------
window.addEventListener("touchstart", (event) => {
  lastTouchY = event.touches[0].clientY;
}, { passive: true });

window.addEventListener("touchmove", (event) => {
  event.preventDefault();
  if (gameState !== "playing" || lastTouchY === null) return;
  if (scroller.contains(event.target)) return;   // si el dedo está en la barra, ya lo cuenta la barra (no contar doble)

  const y = event.touches[0].clientY;
  const delta = lastTouchY - y;     // el dedo sube = "scroll hacia abajo" (igual que en cualquier página)
  lastTouchY = y;

  if (delta > 0) {
    pendingDelta += delta * TOUCH_MULTIPLIER;
    inputKind = "smooth";
    lastInput = "dedo";
  }
}, { passive: false });

window.addEventListener("touchend", () => {
  lastTouchY = null;
});
// -------------------------------------------------------------------------



// Cálculo de la velocidad ---------------------------------------------------------------
// Asistencia: cerca de 1.0× la velocidad se "jala" suavemente hacia 1.0×.
// En el centro ayuda más y en el borde de la zona deja de ayudar (sin saltos bruscos).
function applyAssist(rate) {
  const { zone, strength } = ASSIST[inputKind];
  const distance = rate - 1;
  const absDistance = Math.abs(distance);

  if (absDistance >= zone) return rate;          // lejos de 1.0×: sin ayuda

  const weight = 1 - absDistance / zone;         // 1 justo en 1.0×, 0 en el borde de la zona
  return 1 + distance * (1 - strength * weight);
}

function updateSpeed(dt) {
  // Velocidad cruda (solo para el panel): cuántos píxeles llegaron en este cuadro, entre el tiempo
  rawSpeed = pendingDelta / dt;

  // VOLANTE DE INERCIA
  const friction = INERTIA[inputKind];
  const previousSpeed = smoothSpeed;

  // 1. La fricción le quita velocidad poco a poco (igual a 60 o a 120 cuadros por segundo)
  smoothSpeed *= Math.exp(-friction * dt);

  // 2. Cada movimiento le da un empujón. Multiplicar por la fricción hace que, si haces scroll
  //    a un ritmo constante de X px/s, el volante se estabilice exactamente en X px/s.
  smoothSpeed += pendingDelta * friction;
  pendingDelta = 0;

  // 3. Límite de aceleración: la velocidad no puede subir más de cierto tanto por segundo
  //    (aunque deslices muy rápido, la canción acelera poco a poco). Frenar no tiene límite.
  const maxIncrease = ACCELERATION[inputKind] * TARGET_SPEED * dt;
  if (smoothSpeed > previousSpeed + maxIncrease) {
    smoothSpeed = previousSpeed + maxIncrease;
  }

  if (smoothSpeed < 1) smoothSpeed = 0;     // evita que quede un "0.0001" eterno

  // 4. Convertir a "veces la velocidad normal" y aplicar la asistencia
  speedRate = applyAssist(smoothSpeed / TARGET_SPEED);
}

// Las estrías de la barra giran con la velocidad (da la sensación de una rueda real)
function updateGrip(dt) {
  gripOffset = (gripOffset + smoothSpeed * GRIP_SPEED * dt) % 1000;
  scrollerGrip.style.setProperty("--offset", `${gripOffset.toFixed(1)}px`);
}

// Promedio de los últimos segundos (solo para calibrar)
function updateAverage(now) {
  speedHistory.push({ time: now, speed: smoothSpeed });

  while (speedHistory.length && now - speedHistory[0].time > AVERAGE_WINDOW * 1000) {
    speedHistory.shift();
  }

  const total = speedHistory.reduce((sum, sample) => sum + sample.speed, 0);
  return speedHistory.length ? total / speedHistory.length : 0;
}
// -------------------------------------------------------------------------



// Mostrar los números (solo con DEBUG = true) ---------------------------------------------------------------
function formatTime(seconds) {
  if (!isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${rest}`;
}

function updateReadout(average) {
  if (!DEBUG) return;

  speedRawContainer.innerText = rawSpeed.toFixed(0);
  speedSmoothContainer.innerText = smoothSpeed.toFixed(0);
  speedAverageContainer.innerText = average.toFixed(0);
  speedRateContainer.innerText = speedRate.toFixed(2);

  gameStateContainer.innerText = gameState;
  inputSourceContainer.innerText = lastInput;
  audioRateContainer.innerText = audio.paused ? "pausa" : `${audio.playbackRate.toFixed(2)}×`;
  songTimeContainer.innerText = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
  liveAccuracyContainer.innerText = score.started ? `${getResults().accuracy.toFixed(1)}%` : "—";
}
// -------------------------------------------------------------------------



//---------Loop de animación---------
function animate(now) {
  // dt = segundos desde el cuadro anterior (con tope por si la pestaña estuvo en segundo plano)
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  if (dt > 0) {
    updateSpeed(dt);
    updateAudio();
    updateScore(dt);
    advancePoster(dt);
    updateGrip(dt);
    updateHud();
    const average = updateAverage(now);
    updateReadout(average);
  }

  requestAnimationFrame(animate);
}

createPoster();
requestAnimationFrame(animate);
// -------------------------------------------------------------------------