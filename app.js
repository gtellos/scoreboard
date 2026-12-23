// Gannitello Arena — Iconic Scoreboard + Official Logos + Voice Control

(function () {
  const STORAGE_KEY = 'gannitello_arena_scoreboard_v4';
  const VALID_THEMES = ['clash', 'swiss', 'jumbotron'];

  const defaultState = {
    theme: 'clash',
    homeTeamId: 'man-utd',
    awayTeamId: 'man-city',
    homeScore: 0,
    awayScore: 0,
    soundEnabled: true,
    voiceStayOn: false
  };

  let state = loadState();
  let activeModalSide = null;
  let activeFilter = 'all';
  let hypeTimeout = null;
  let voiceToastTimeout = null;
  let audioCtx = null;
  let scoreHistory = [];

  // Voice Recognition state
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const isAndroid = /Android/i.test(navigator.userAgent);
  let recognition = null;
  let voiceActive = false;
  let voiceWindowEndsAt = 0;
  let interimCommitTimer = null;
  let handledResultIndex = -1;
  const VOICE_TAP_WINDOW_MS = 18000; // Generous 18-second listen window per tap on Android

  // DOM References
  const body = document.body;
  const themeChips = document.querySelectorAll('.theme-chip');
  const btnToggleBezel = document.getElementById('btnToggleBezel');
  const btnReturnPreview = document.getElementById('btnReturnPreview');
  const btnBrowserFullscreen = document.getElementById('btnBrowserFullscreen');

  const btnVoice = document.getElementById('btnVoice');
  const voiceBtnLabel = document.getElementById('voiceBtnLabel');
  const voiceToast = document.getElementById('voiceToast');
  const voiceToastText = document.getElementById('voiceToastText');
  const btnVoiceStayOn = document.getElementById('btnVoiceStayOn');

  const btnSound = document.getElementById('btnSound');
  const soundIconOn = document.getElementById('soundIconOn');
  const soundIconOff = document.getElementById('soundIconOff');
  const btnSwap = document.getElementById('btnSwap');
  const btnReset = document.getElementById('btnReset');
  const btnRandomMatchup = document.getElementById('btnRandomMatchup');

  const hypeBanner = document.getElementById('hypeBanner');
  const hypeText = document.getElementById('hypeText');

  const teamModal = document.getElementById('teamModal');
  const modalTitle = document.getElementById('modalTitle');
  const teamGrid = document.getElementById('teamGrid');
  const tabButtons = document.querySelectorAll('.tab-btn');
  const btnCloseModal = document.getElementById('btnCloseModal');

  const resetModal = document.getElementById('resetModal');
  const btnCancelReset = document.getElementById('btnCancelReset');
  const btnConfirmReset = document.getElementById('btnConfirmReset');

  const confettiCanvas = document.getElementById('confettiCanvas');
  const confettiCtx = confettiCanvas.getContext('2d');
  let confettiParticles = [];
  let confettiAnimId = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultState };
      const parsed = JSON.parse(raw);
      return {
        ...defaultState,
        ...parsed,
        theme: VALID_THEMES.includes(parsed.theme) ? parsed.theme : defaultState.theme
      };
    } catch {
      return { ...defaultState };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          theme: state.theme,
          homeTeamId: state.homeTeamId,
          awayTeamId: state.awayTeamId,
          homeScore: state.homeScore,
          awayScore: state.awayScore,
          soundEnabled: state.soundEnabled,
          voiceStayOn: state.voiceStayOn
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  function getTeam(id) {
    return TEAMS.find((t) => t.id === id) || TEAMS[0];
  }

  // Render official 500x500 logo with seamless offline SVG fallback
  function renderLogoInto(container, team) {
    container.innerHTML = '';
    if (team.logoUrl) {
      const img = document.createElement('img');
      img.src = team.logoUrl;
      img.alt = `${team.name} logo`;
      img.draggable = false;
      img.onerror = () => {
        container.innerHTML = team.crest;
      };
      container.appendChild(img);
    } else {
      container.innerHTML = team.crest;
    }
  }

  // =========================================================
  // THEME VARIATION SWITCHER
  // =========================================================
  function applyTheme(themeName) {
    if (!VALID_THEMES.includes(themeName)) return;
    state.theme = themeName;
    body.setAttribute('data-theme', themeName);
    themeChips.forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.themeChoice === themeName);
    });
    saveState();
    setTimeout(resizeConfetti, 50);
  }

  // =========================================================
  // VOICE SCORING (Web Speech API)
  // =========================================================
  function showVoiceToast(message, autoHideMs) {
    voiceToastText.textContent = message;
    voiceToast.classList.add('show');
    clearTimeout(voiceToastTimeout);
    if (autoHideMs) {
      voiceToastTimeout = setTimeout(() => {
        if (!voiceActive) {
          voiceToast.classList.remove('show');
        } else {
          const home = getTeam(state.homeTeamId).name;
          const away = getTeam(state.awayTeamId).name;
          voiceToastText.textContent = `Listening… try "Goal ${home}" or "Goal ${away}"`;
        }
      }, autoHideMs);
    }
  }

  function matchSideFromTranscript(text) {
    const homeTeam = getTeam(state.homeTeamId);
    const awayTeam = getTeam(state.awayTeamId);

    const buildTerms = (team, sideWords) => {
      const words = team.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 3 && w !== 'fc' && w !== 'man');
      return [
        team.name.toLowerCase(),
        team.short.toLowerCase(),
        ...words,
        ...(team.aliases || []),
        ...sideWords
      ];
    };

    const homeTerms = buildTerms(homeTeam, ['left', 'home', 'top', 'team one', 'team 1', 'first']);
    const awayTerms = buildTerms(awayTeam, ['right', 'away', 'bottom', 'team two', 'team 2', 'second']);

    // Remove any word shared by both active teams (e.g. "manchester" in Man Utd vs Man City)
    const homeSet = new Set(homeTerms);
    const awaySet = new Set(awayTerms);
    const uniqueHome = [...homeSet].filter((t) => !awaySet.has(t));
    const uniqueAway = [...awaySet].filter((t) => !homeSet.has(t));

    const hasMatch = (terms) =>
      terms.some((term) => new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));

    const matchHome = hasMatch(uniqueHome);
    const matchAway = hasMatch(uniqueAway);
    if (matchHome && !matchAway) return 'home';
    if (matchAway && !matchHome) return 'away';
    return null;
  }

  function handleVoiceAlternatives(alternatives) {
    if (!alternatives || alternatives.length === 0) return false;

    const primaryText = alternatives[0].trim();

    for (const rawTranscript of alternatives) {
      const text = rawTranscript.toLowerCase().trim();
      if (!text) continue;

      if (/\b(undo|take that back|never mind|oops)\b/.test(text)) {
        if (scoreHistory.length > 0) {
          const last = scoreHistory.pop();
          updateScore(last.side, -last.delta, { recordHistory: false });
          showVoiceToast(`"${rawTranscript}" → Undid last score`, 2400);
        } else {
          showVoiceToast(`"${rawTranscript}" → Nothing to undo`, 2000);
        }
        return true;
      }

      if (/\b(swap|switch)\b.*\b(sides|teams)\b/.test(text)) {
        swapSides();
        showVoiceToast(`"${rawTranscript}" → Swapped sides`, 2200);
        return true;
      }

      if (/\b(reset|clear)\b.*\b(score|scores|match|game|board)\b|\bnew game\b|\bnew match\b/.test(text)) {
        confirmResetMatch();
        showVoiceToast(`"${rawTranscript}" → Match reset`, 2200);
        return true;
      }

      const side = matchSideFromTranscript(text);
      if (!side) continue;

      const isMinus = /\b(minus|subtract|remove|take away|down|negative|cancel|less|back)\b/.test(text);
      const isPlus = /\b(goal|gold|go|score|scores|scored|point|points|plus|add|bucket|one|win|yay)\b/.test(text);

      if (isMinus) {
        const team = getTeam(side === 'home' ? state.homeTeamId : state.awayTeamId);
        updateScore(side, -1);
        showVoiceToast(`"${rawTranscript}" → -1 ${team.name}`, 2400);
        return true;
      }

      // When tapping to speak (or when a scoring word is used), score +1 for the matched team
      if (isPlus || !state.voiceStayOn) {
        const team = getTeam(side === 'home' ? state.homeTeamId : state.awayTeamId);
        updateScore(side, 1);
        showVoiceToast(`"${rawTranscript}" → +1 ${team.name}!`, 2400);
        return true;
      }
    }

    showVoiceToast(`Heard "${primaryText}" — try "${getTeam(state.homeTeamId).name}" or "Undo"`, 2400);
    return false;
  }

  function finishSingleListenIfNeeded() {
    if (isAndroid && !state.voiceStayOn) {
      voiceActive = false;
      voiceWindowEndsAt = 0;
      renderVoiceState();
      if (recognition) {
        try {
          recognition.stop();
        } catch {
          // Ignore
        }
      }
    }
  }

  function startVoice() {
    if (!SpeechRecognition) {
      showVoiceToast('Voice requires Chrome or WebView with mic permission', 3600);
      return;
    }

    if (!recognition) {
      recognition = new SpeechRecognition();
      recognition.continuous = !isAndroid;
      recognition.interimResults = true;
      recognition.maxAlternatives = 5;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        handledResultIndex = -1;
      };

      recognition.onresult = (event) => {
        const idx = event.results.length - 1;
        if (idx <= handledResultIndex) return;

        const result = event.results[idx];
        if (!result) return;

        const alts = [];
        for (let i = 0; i < result.length; i++) {
          alts.push(result[i].transcript);
        }

        clearTimeout(interimCommitTimer);

        if (result.isFinal) {
          handledResultIndex = idx;
          const matched = handleVoiceAlternatives(alts);
          if (matched) {
            finishSingleListenIfNeeded();
          }
        } else {
          // Live visual feedback so kids know the mic is hearing them
          const liveText = alts[0]?.trim();
          if (liveText) {
            showVoiceToast(`Hearing: "${liveText}"…`);
            // If speech pauses briefly (550ms) on a valid command, trigger right away instead of waiting for timeout
            interimCommitTimer = setTimeout(() => {
              if (idx <= handledResultIndex || !voiceActive) return;
              const matched = handleVoiceAlternatives(alts);
              if (matched) {
                handledResultIndex = idx;
                finishSingleListenIfNeeded();
              }
            }, 550);
          }
        }
      };

      recognition.onerror = (event) => {
        clearTimeout(interimCommitTimer);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          voiceActive = false;
          voiceWindowEndsAt = 0;
          renderVoiceState();
          showVoiceToast('Microphone blocked — allow Mic in Android & Fully Kiosk settings', 3800);
        } else if (event.error === 'no-speech' && isAndroid && !state.voiceStayOn && Date.now() >= voiceWindowEndsAt) {
          voiceActive = false;
          renderVoiceState();
          showVoiceToast('Mic timed out — tap Mic anytime to speak', 2200);
        }
      };

      recognition.onend = () => {
        clearTimeout(interimCommitTimer);
        if (!voiceActive) return;

        // Keep listening if Stay On is enabled, on desktop, or while inside the 18-second Android tap window
        const keepGoing = state.voiceStayOn || !isAndroid || Date.now() < voiceWindowEndsAt;
        if (keepGoing) {
          setTimeout(() => {
            if (!voiceActive) return;
            try {
              recognition.start();
            } catch {
              // Ignore restart race
            }
          }, 250);
        } else {
          voiceActive = false;
          renderVoiceState();
          voiceToast.classList.remove('show');
        }
      };
    }

    try {
      voiceActive = true;
      voiceWindowEndsAt = Date.now() + VOICE_TAP_WINDOW_MS;
      handledResultIndex = -1;
      recognition.continuous = !isAndroid;
      recognition.start();
      renderVoiceState();
      const home = getTeam(state.homeTeamId).name;
      const away = getTeam(state.awayTeamId).name;
      showVoiceToast(
        state.voiceStayOn
          ? `Always listening… say "Goal ${home}" or "Goal ${away}"`
          : `Listening (18s)… say "${home}", "${away}", or "Undo"`
      );
    } catch {
      voiceActive = false;
      renderVoiceState();
    }
  }

  function stopVoice() {
    voiceActive = false;
    voiceWindowEndsAt = 0;
    clearTimeout(interimCommitTimer);
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // Ignore
      }
    }
    renderVoiceState();
    voiceToast.classList.remove('show');
  }

  function toggleVoice() {
    if (voiceActive) {
      stopVoice();
    } else {
      startVoice();
    }
  }

  function toggleVoiceStayOn() {
    state.voiceStayOn = !state.voiceStayOn;
    saveState();
    renderVoiceState();
    if (voiceActive) {
      const home = getTeam(state.homeTeamId).name;
      const away = getTeam(state.awayTeamId).name;
      showVoiceToast(
        state.voiceStayOn
          ? `Stay On enabled — say "Goal ${home}" or "Goal ${away}" anytime`
          : `Tap-to-speak (18s window) — say "${home}" or "${away}"`
      );
    }
  }

  function renderVoiceState() {
    btnVoice.classList.toggle('listening', voiceActive);
    voiceBtnLabel.textContent = voiceActive ? 'Listening' : 'Voice';
    if (btnVoiceStayOn) {
      btnVoiceStayOn.classList.toggle('active', state.voiceStayOn);
      btnVoiceStayOn.textContent = state.voiceStayOn ? 'Stay On: ON' : 'Stay On: Off';
    }
  }

  // =========================================================
  // SYNTHESIZED STADIUM SOUND EFFECTS (Web Audio API)
  // =========================================================
  function ensureAudio() {
    if (!state.soundEnabled) return null;
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playScoreChime() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      gain.gain.setValueAtTime(0.001, now + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.16, now + i * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.28);
    });
  }

  function playMinusClick() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.12);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  function playBuzzer() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    [140, 185].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.88);
    });
  }

  // =========================================================
  // CONFETTI BURST
  // =========================================================
  function resizeConfetti() {
    const rect = confettiCanvas.parentElement.getBoundingClientRect();
    confettiCanvas.width = rect.width;
    confettiCanvas.height = rect.height;
  }

  function burstConfetti(side, primaryColor, secondaryColor, accentColor) {
    resizeConfetti();
    const isStacked = state.theme === 'swiss';
    const originX = isStacked
      ? confettiCanvas.width * 0.72
      : side === 'home'
        ? confettiCanvas.width * 0.25
        : confettiCanvas.width * 0.75;
    const originY = isStacked
      ? side === 'home'
        ? confettiCanvas.height * 0.38
        : confettiCanvas.height * 0.74
      : confettiCanvas.height * 0.68;

    const colors = [primaryColor, secondaryColor, accentColor, '#FFFFFF'];

    for (let i = 0; i < 42; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 8;
      confettiParticles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.6,
        size: 5 + Math.random() * 5.5,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 0.24,
        life: 1
      });
    }

    if (!confettiAnimId) {
      animateConfetti();
    }
  }

  function animateConfetti() {
    confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    confettiParticles = confettiParticles.filter((p) => p.life > 0.02);

    for (const p of confettiParticles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22;
      p.rot += p.vrot;
      p.life -= 0.019;

      confettiCtx.save();
      confettiCtx.globalAlpha = Math.max(0, p.life);
      confettiCtx.translate(p.x, p.y);
      confettiCtx.rotate(p.rot);
      confettiCtx.fillStyle = p.color;
      confettiCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.58);
      confettiCtx.restore();
    }

    if (confettiParticles.length > 0) {
      confettiAnimId = requestAnimationFrame(animateConfetti);
    } else {
      confettiAnimId = null;
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }

  // =========================================================
  // RENDERING
  // =========================================================
  function renderSide(side) {
    const team = getTeam(side === 'home' ? state.homeTeamId : state.awayTeamId);
    const score = side === 'home' ? state.homeScore : state.awayScore;

    document.documentElement.style.setProperty(`--${side}-bg`, team.panelBg);
    document.documentElement.style.setProperty(`--${side}-fg`, team.panelText);
    document.documentElement.style.setProperty(`--${side}-primary`, team.primary);
    document.documentElement.style.setProperty(`--${side}-text`, team.textOnPrimary);

    renderLogoInto(document.getElementById(`crest-${side}`), team);
    document.getElementById(`name-${side}`).textContent = team.name;
    document.getElementById(`score-${side}`).textContent = score;
  }

  function renderLeadState() {
    const homePanel = document.getElementById('panel-home');
    const awayPanel = document.getElementById('panel-away');
    homePanel.classList.toggle('leading', state.homeScore > state.awayScore);
    awayPanel.classList.toggle('leading', state.awayScore > state.homeScore);
  }

  function renderSound() {
    soundIconOn.hidden = !state.soundEnabled;
    soundIconOff.hidden = state.soundEnabled;
  }

  function renderAll() {
    applyTheme(state.theme);
    renderSide('home');
    renderSide('away');
    renderLeadState();
    renderSound();
    renderVoiceState();
  }

  // =========================================================
  // ACTIONS
  // =========================================================
  function triggerHype(teamShort) {
    const phrase = SCORE_CALLOUTS[Math.floor(Math.random() * SCORE_CALLOUTS.length)];
    hypeText.textContent = `${teamShort} — ${phrase}`;
    hypeBanner.classList.add('show');
    clearTimeout(hypeTimeout);
    hypeTimeout = setTimeout(() => {
      hypeBanner.classList.remove('show');
    }, 1400);
  }

  function updateScore(side, delta, options = { recordHistory: true }) {
    const key = side === 'home' ? 'homeScore' : 'awayScore';
    const next = Math.max(0, state[key] + delta);
    if (next === state[key]) return;

    if (options.recordHistory) {
      scoreHistory.push({ side, delta });
      if (scoreHistory.length > 30) scoreHistory.shift();
    }

    state[key] = next;
    const scoreEl = document.getElementById(`score-${side}`);
    scoreEl.textContent = next;
    scoreEl.classList.remove('pop');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('pop');
    setTimeout(() => scoreEl.classList.remove('pop'), 180);

    const team = getTeam(side === 'home' ? state.homeTeamId : state.awayTeamId);
    if (delta > 0) {
      playScoreChime();
      burstConfetti(side, team.primary, team.secondary, team.accent);
      triggerHype(team.short);
    } else {
      playMinusClick();
    }

    renderLeadState();
    saveState();
  }

  function swapSides() {
    [state.homeTeamId, state.awayTeamId] = [state.awayTeamId, state.homeTeamId];
    [state.homeScore, state.awayScore] = [state.awayScore, state.homeScore];
    renderAll();
    saveState();
  }

  function randomMatchup() {
    const shuffled = [...TEAMS].sort(() => Math.random() - 0.5);
    state.homeTeamId = shuffled[0].id;
    state.awayTeamId = shuffled[1].id;
    state.homeScore = 0;
    state.awayScore = 0;
    scoreHistory = [];
    closeTeamPicker();
    renderAll();
    saveState();
  }

  function confirmResetMatch() {
    state.homeScore = 0;
    state.awayScore = 0;
    scoreHistory = [];
    resetModal.hidden = true;
    renderAll();
    saveState();
  }

  // =========================================================
  // TEAM PICKER MODAL
  // =========================================================
  function openTeamPicker(side) {
    activeModalSide = side;
    modalTitle.textContent = side === 'home' ? 'Select Left Team' : 'Select Right Team';
    renderTeamGrid();
    teamModal.hidden = false;
  }

  function closeTeamPicker() {
    teamModal.hidden = true;
    activeModalSide = null;
  }

  function renderTeamGrid() {
    const currentId = activeModalSide === 'home' ? state.homeTeamId : state.awayTeamId;
    const filtered = TEAMS.filter((t) => activeFilter === 'all' || t.category === activeFilter);

    teamGrid.innerHTML = '';
    filtered.forEach((team) => {
      const btn = document.createElement('button');
      btn.className = `team-option ${team.id === currentId ? 'selected' : ''}`;
      btn.dataset.teamId = team.id;

      const crestWrap = document.createElement('div');
      crestWrap.className = 'team-option-crest';
      renderLogoInto(crestWrap, team);

      const textWrap = document.createElement('div');
      textWrap.innerHTML = `
        <div class="team-option-name">${team.name}</div>
        <div class="team-option-sub">${team.subtitle}</div>
      `;

      btn.appendChild(crestWrap);
      btn.appendChild(textWrap);
      btn.addEventListener('click', () => {
        if (activeModalSide === 'home') {
          state.homeTeamId = team.id;
        } else if (activeModalSide === 'away') {
          state.awayTeamId = team.id;
        }
        renderAll();
        saveState();
        closeTeamPicker();
      });

      teamGrid.appendChild(btn);
    });
  }

  // =========================================================
  // PREVIEW / KIOSK MODE
  // =========================================================
  function toggleFramePreview() {
    body.classList.toggle('frame-preview-on');
    setTimeout(resizeConfetti, 60);
  }

  function toggleBrowserFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  // =========================================================
  // EVENT LISTENERS
  // =========================================================
  themeChips.forEach((chip) => {
    chip.addEventListener('click', () => applyTheme(chip.dataset.themeChoice));
  });

  document.querySelectorAll('.ctrl-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateScore(btn.dataset.side, Number(btn.dataset.delta));
    });
  });

  document.querySelectorAll('[data-pick-side]').forEach((btn) => {
    btn.addEventListener('click', () => openTeamPicker(btn.dataset.pickSide));
  });

  tabButtons.forEach((tab) => {
    tab.addEventListener('click', () => {
      activeFilter = tab.dataset.filter;
      tabButtons.forEach((b) => b.classList.toggle('active', b === tab));
      renderTeamGrid();
    });
  });

  btnCloseModal.addEventListener('click', closeTeamPicker);
  teamModal.addEventListener('click', (e) => {
    if (e.target === teamModal) closeTeamPicker();
  });

  btnVoice.addEventListener('click', toggleVoice);
  if (btnVoiceStayOn) {
    btnVoiceStayOn.addEventListener('click', toggleVoiceStayOn);
  }

  btnSound.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    renderSound();
    saveState();
  });

  btnSwap.addEventListener('click', swapSides);
  btnRandomMatchup.addEventListener('click', randomMatchup);

  btnReset.addEventListener('click', () => {
    resetModal.hidden = false;
  });
  btnCancelReset.addEventListener('click', () => {
    resetModal.hidden = true;
  });
  btnConfirmReset.addEventListener('click', confirmResetMatch);
  resetModal.addEventListener('click', (e) => {
    if (e.target === resetModal) resetModal.hidden = true;
  });

  btnToggleBezel.addEventListener('click', toggleFramePreview);
  btnReturnPreview.addEventListener('click', toggleFramePreview);
  btnBrowserFullscreen.addEventListener('click', toggleBrowserFullscreen);

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (!teamModal.hidden || !resetModal.hidden) {
      if (e.key === 'Escape') {
        closeTeamPicker();
        resetModal.hidden = true;
      }
      return;
    }

    switch (e.key.toLowerCase()) {
      case '1':
        applyTheme('clash');
        break;
      case '2':
        applyTheme('swiss');
        break;
      case '3':
        applyTheme('jumbotron');
        break;
      case 'v':
        toggleVoice();
        break;
      case 'q':
      case 'arrowup':
        e.preventDefault();
        updateScore('home', 1);
        break;
      case 'a':
      case 'arrowdown':
        e.preventDefault();
        updateScore('home', -1);
        break;
      case 'p':
      case 'arrowright':
        e.preventDefault();
        updateScore('away', 1);
        break;
      case 'l':
      case 'arrowleft':
        e.preventDefault();
        updateScore('away', -1);
        break;
      case 's':
        swapSides();
        break;
      case 'm':
        state.soundEnabled = !state.soundEnabled;
        renderSound();
        saveState();
        break;
      case 'r':
        resetModal.hidden = false;
        break;
      case 'f':
        toggleFramePreview();
        break;
    }
  });

  window.addEventListener('resize', resizeConfetti);

  const params = new URLSearchParams(window.location.search);
  if (params.get('kiosk') === '1') {
    body.classList.remove('frame-preview-on');
  }
  const urlTheme = params.get('theme');
  if (urlTheme && VALID_THEMES.includes(urlTheme)) {
    state.theme = urlTheme;
  }

  renderAll();
  resizeConfetti();
})();
