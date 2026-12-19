(() => {
  'use strict';

  const videoShell = document.querySelector('#video-shell');
  const playerTarget = document.querySelector('#youtube-player');

  if (!videoShell || !playerTarget) return;

  const videoId = videoShell.dataset.videoId;
  const loadingElement = document.querySelector('#video-loading');
  const startButton = document.querySelector('#video-start');
  const controls = document.querySelector('#video-controls');
  const playToggle = document.querySelector('#play-toggle');
  const rewindButton = document.querySelector('#rewind-video');
  const muteToggle = document.querySelector('#mute-toggle');
  const fullscreenToggle = document.querySelector('#fullscreen-toggle');
  const progress = document.querySelector('#watch-progress');
  const timeElement = document.querySelector('#video-time');
  const watchMessage = document.querySelector('#watch-message');
  const errorElement = document.querySelector('#video-error');
  const retryButton = document.querySelector('#video-retry');
  const whatsAppCtas = [...document.querySelectorAll('.js-whatsapp-cta')];
  const stockLayout = document.querySelector('[data-total-kits][data-sold-kits]');

  const whatsAppNumber = '5511989552451';
  const whatsAppMessage = 'Olá! Assisti ao vídeo até o final e quero garantir meu Kit Embaixador MeuZovo do primeiro lote.';
  const whatsAppUrl = `https://wa.me/${whatsAppNumber}?text=${encodeURIComponent(whatsAppMessage)}`;
  const completionStorageKey = `meuzovo:rx-semente:complete:${videoId}`;
  const watchedMilestones = new Set();

  let player;
  let duration = 686;
  let furthestTime = 0;
  let lastSampleAt = performance.now();
  let monitorId;
  let apiTimeoutId;
  let hasStarted = false;
  let isComplete = false;
  let currentState = -1;

  function trackEvent(eventName, parameters = {}) {
    const detail = {
      event: eventName,
      page: 'rx-semente',
      videoId,
      ...parameters
    };

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(detail);
    document.dispatchEvent(new CustomEvent('meuzovo:analytics', { detail }));
  }

  function setupInventory() {
    if (!stockLayout) return;

    const total = Number.parseInt(stockLayout.dataset.totalKits, 10);
    const sold = Number.parseInt(stockLayout.dataset.soldKits, 10);

    if (!Number.isFinite(total) || !Number.isFinite(sold) || total <= 0) return;

    const normalizedSold = Math.min(Math.max(sold, 0), total);
    const remaining = total - normalizedSold;
    const meter = stockLayout.querySelector('.stock-meter');

    stockLayout.querySelectorAll('[data-total-count]').forEach((element) => {
      element.textContent = String(total);
    });
    stockLayout.querySelectorAll('[data-sold-count]').forEach((element) => {
      element.textContent = String(normalizedSold);
    });
    stockLayout.querySelectorAll('[data-remaining-count]').forEach((element) => {
      element.textContent = String(remaining);
    });

    if (meter) {
      meter.max = total;
      meter.value = normalizedSold;
      meter.setAttribute('aria-valuetext', `${normalizedSold} de ${total} kits vendidos`);
      meter.textContent = `${normalizedSold} de ${total} kits vendidos`;
    }
  }

  function formatTime(value) {
    const safeValue = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    const minutes = Math.floor(safeValue / 60);
    const seconds = safeValue % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function playbackMessage(percent) {
    if (percent >= 75) return 'ÚLTIMA SÉRIE. CONTINUE ATÉ O FINAL PARA LIBERAR A PROPOSTA.';
    if (percent >= 50) return 'METADE DO WOD. A PROPOSTA CONTINUA BLOQUEADA ATÉ O FINAL.';
    if (percent >= 25) return 'AGORA VOCÊ ENTENDE DE ONDE ISSO VEIO. CONTINUE.';
    return 'O AQUECIMENTO COMEÇOU. ASSISTA ATÉ O FINAL PARA LIBERAR O ACESSO.';
  }

  function updateProgress(currentTime = 0) {
    const watchedPercent = duration > 0 ? Math.min((furthestTime / duration) * 100, 100) : 0;
    const visualPercent = isComplete ? 100 : watchedPercent;

    progress.value = visualPercent;
    progress.setAttribute('aria-valuetext', `${Math.round(visualPercent)}% assistido`);
    progress.textContent = `${Math.round(visualPercent)}%`;
    timeElement.textContent = `${formatTime(currentTime)} / ${formatTime(duration)}`;

    [25, 50, 75].forEach((milestone) => {
      if (visualPercent >= milestone && !watchedMilestones.has(milestone)) {
        watchedMilestones.add(milestone);
        trackEvent('video_progress', { percent: milestone });
      }
    });

    if (!isComplete && currentState === window.YT?.PlayerState?.PLAYING) {
      watchMessage.textContent = playbackMessage(visualPercent);
    }
  }

  function setPlayButton(isPlaying) {
    playToggle.setAttribute('aria-label', isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo');
    playToggle.querySelector('span').textContent = isPlaying ? 'Ⅱ' : '▶';
  }

  function setMuteButton(isMuted) {
    muteToggle.setAttribute('aria-label', isMuted ? 'Ativar som' : 'Desativar som');
    muteToggle.querySelector('span').textContent = isMuted ? 'MUDO' : 'VOL';
  }

  function monitorPlayback() {
    if (!player || typeof player.getCurrentTime !== 'function') return;

    const now = performance.now();
    const elapsed = Math.max((now - lastSampleAt) / 1000, 0);
    const currentTime = player.getCurrentTime() || 0;

    if (currentState === window.YT.PlayerState.PLAYING && !isComplete) {
      const naturalAdvance = Math.max(elapsed * 1.35, 1.25);
      const maximumAllowedTime = furthestTime + naturalAdvance;

      if (currentTime > maximumAllowedTime && currentTime < duration - 1) {
        player.seekTo(furthestTime, true);
        watchMessage.textContent = 'O avanço está bloqueado. Continue assistindo a partir do último ponto alcançado.';
        trackEvent('video_forward_blocked', {
          attemptedSecond: Math.round(currentTime),
          allowedSecond: Math.round(furthestTime)
        });
      } else {
        furthestTime = Math.max(furthestTime, currentTime);
      }
    }

    lastSampleAt = now;
    updateProgress(currentTime);
  }

  function startMonitor() {
    if (monitorId) return;
    lastSampleAt = performance.now();
    monitorId = window.setInterval(monitorPlayback, 250);
  }

  function showPlayerError() {
    window.clearTimeout(apiTimeoutId);
    const errorTitle = errorElement.querySelector('strong');
    const errorDescription = errorElement.querySelector('span');

    if (window.location.protocol === 'file:') {
      errorTitle.textContent = 'ABRA A PÁGINA POR UM SERVIDOR LOCAL.';
      errorDescription.textContent = 'O YouTube bloqueia vídeos incorporados quando o HTML é aberto diretamente por file://.';
    } else {
      errorTitle.textContent = 'Não foi possível carregar o vídeo.';
      errorDescription.textContent = 'Verifique sua conexão e tente novamente.';
    }

    loadingElement.hidden = true;
    startButton.hidden = true;
    controls.hidden = true;
    errorElement.hidden = false;
    videoShell.classList.remove('is-ready', 'is-playing');
    videoShell.classList.add('has-error');
    watchMessage.textContent = 'O vídeo não carregou. Tente novamente para continuar.';
  }

  function addOfferToStructuredData() {
    const schemaElement = document.querySelector('#launch-schema');
    if (!schemaElement) return;

    try {
      const schema = JSON.parse(schemaElement.textContent);
      const product = schema['@graph']?.find((item) => item['@id']?.endsWith('#product'));
      if (!product || product.offers) return;

      const total = Number.parseInt(stockLayout?.dataset.totalKits ?? '300', 10);
      const sold = Number.parseInt(stockLayout?.dataset.soldKits ?? '0', 10);
      const remaining = Math.max(total - sold, 0);

      product.offers = {
        '@type': 'Offer',
        url: 'https://meuzovo.app.br/rx-semente.html',
        priceCurrency: 'BRL',
        price: '175.90',
        availability: 'https://schema.org/LimitedAvailability',
        inventoryLevel: {
          '@type': 'QuantitativeValue',
          value: remaining,
          unitText: 'kits disponiveis'
        },
        shippingDetails: {
          '@type': 'OfferShippingDetails',
          shippingRate: {
            '@type': 'MonetaryAmount',
            value: '0',
            currency: 'BRL'
          },
          shippingDestination: {
            '@type': 'DefinedRegion',
            addressCountry: 'BR'
          }
        },
        seller: {
          '@id': 'https://meuzovo.app.br/#organization'
        }
      };
      schemaElement.textContent = JSON.stringify(schema);
    } catch {
      trackEvent('structured_data_error');
    }
  }

  function unlockWhatsApp({ restored = false } = {}) {
    if (isComplete) return;

    isComplete = true;
    furthestTime = duration;
    if (restored) [25, 50, 75].forEach((milestone) => watchedMilestones.add(milestone));
    updateProgress(duration);
    document.body.classList.remove('content-locked');
    document.body.classList.add('content-unlocked');
    addOfferToStructuredData();

    whatsAppCtas.forEach((cta) => {
      cta.href = whatsAppUrl;
      cta.target = '_blank';
      cta.rel = 'noopener';
      cta.classList.remove('is-locked');
      cta.classList.add('is-unlocked');
      cta.setAttribute('aria-disabled', 'false');
      cta.tabIndex = 0;

      const label = cta.querySelector('.cta-label');
      if (label) label.textContent = cta.dataset.unlockedLabel;
    });

    watchMessage.textContent = restored
      ? 'ACESSO RESTAURADO. A PROPOSTA E O WHATSAPP ESTÃO LIBERADOS.'
      : 'ACESSO CONQUISTADO. A PROPOSTA E O WHATSAPP ESTÃO LIBERADOS.';
    watchMessage.classList.add('is-complete');

    if (restored) {
      trackEvent('offer_restored');
      return;
    }

    try {
      localStorage.setItem(completionStorageKey, '1');
    } catch {
      trackEvent('completion_storage_error');
    }

    trackEvent('video_complete', { percent: 100, duration: Math.round(duration) });
    trackEvent('offer_reveal', { value: 175.90, currency: 'BRL' });

    const firstCta = whatsAppCtas[0];
    if (firstCta) firstCta.focus({ preventScroll: true });
  }

  function handlePlayerReady(event) {
    window.clearTimeout(apiTimeoutId);
    player = event.target;
    duration = player.getDuration() || duration;
    loadingElement.hidden = true;
    errorElement.hidden = true;
    startButton.hidden = false;
    videoShell.classList.remove('has-error');
    videoShell.classList.add('is-ready');
    updateProgress(0);
    setMuteButton(player.isMuted());
    trackEvent('video_ready', { duration: Math.round(duration) });
  }

  function handlePlayerStateChange(event) {
    currentState = event.data;
    lastSampleAt = performance.now();

    if (event.data === window.YT.PlayerState.PLAYING) {
      if (!hasStarted) {
        hasStarted = true;
        trackEvent('video_start');
      } else {
        trackEvent('video_resume', { second: Math.round(player.getCurrentTime()) });
      }

      videoShell.classList.add('is-playing');
      videoShell.classList.add('has-started');
      startButton.hidden = true;
      controls.hidden = false;
      setPlayButton(true);
      watchMessage.textContent = playbackMessage(duration > 0 ? (furthestTime / duration) * 100 : 0);
      startMonitor();
      return;
    }

    if (event.data === window.YT.PlayerState.PAUSED) {
      setPlayButton(false);
      monitorPlayback();
      trackEvent('video_pause', { second: Math.round(player.getCurrentTime()) });
      return;
    }

    if (event.data === window.YT.PlayerState.BUFFERING) {
      watchMessage.textContent = 'Carregando o vídeo. Seu progresso está preservado nesta sessão.';
      return;
    }

    if (event.data === window.YT.PlayerState.ENDED) {
      monitorPlayback();
      const completionThreshold = Math.max(duration - 4, duration * .985);

      if (furthestTime >= completionThreshold) {
        unlockWhatsApp();
      } else {
        player.seekTo(furthestTime, true);
        setPlayButton(false);
        watchMessage.textContent = 'Ainda falta uma parte do vídeo. Continue do último ponto assistido para liberar o acesso.';
      }
    }
  }

  function createPlayer() {
    if (player || !window.YT || typeof window.YT.Player !== 'function') return;

    const playerVars = {
      autoplay: 0,
      cc_lang_pref: 'pt',
      cc_load_policy: 1,
      controls: 0,
      disablekb: 1,
      enablejsapi: 1,
      fs: 0,
      iv_load_policy: 3,
      playsinline: 1,
      rel: 0
    };

    const hasWebOrigin = /^https?:$/.test(window.location.protocol);
    playerVars.origin = hasWebOrigin ? window.location.origin : 'https://meuzovo.app.br';
    playerVars.widget_referrer = hasWebOrigin ? window.location.href : 'https://meuzovo.app.br/rx-semente.html';

    player = new window.YT.Player(playerTarget, {
      videoId,
      host: 'https://www.youtube.com',
      playerVars,
      events: {
        onReady: handlePlayerReady,
        onStateChange: handlePlayerStateChange,
        onError: (event) => {
          trackEvent('video_error', { code: event.data });
          showPlayerError();
        },
        onPlaybackRateChange: (event) => {
          if (event.data !== 1 && player?.setPlaybackRate) {
            player.setPlaybackRate(1);
            trackEvent('video_speed_reset', { attemptedRate: event.data });
          }
        }
      }
    });
  }

  function loadYouTubeApi() {
    if (window.YT && typeof window.YT.Player === 'function') {
      createPlayer();
      return;
    }

    window.onYouTubeIframeAPIReady = createPlayer;

    if (!document.querySelector('#youtube-iframe-api')) {
      const script = document.createElement('script');
      script.id = 'youtube-iframe-api';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.addEventListener('error', showPlayerError);
      document.head.append(script);
    }

    apiTimeoutId = window.setTimeout(showPlayerError, 15000);
  }

  startButton.addEventListener('click', () => {
    if (!player?.playVideo) return;
    startButton.hidden = true;
    player.playVideo();
  });

  playToggle.addEventListener('click', () => {
    if (!player) return;

    if (currentState === window.YT.PlayerState.PLAYING) {
      player.pauseVideo();
    } else {
      player.playVideo();
    }
  });

  rewindButton.addEventListener('click', () => {
    if (!player) return;
    const destination = Math.max((player.getCurrentTime() || 0) - 10, 0);
    player.seekTo(destination, true);
    lastSampleAt = performance.now();
    trackEvent('video_rewind', { destinationSecond: Math.round(destination) });
  });

  muteToggle.addEventListener('click', () => {
    if (!player) return;

    if (player.isMuted()) {
      player.unMute();
    } else {
      player.mute();
    }

    setMuteButton(player.isMuted());
  });

  fullscreenToggle.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (videoShell.requestFullscreen) {
        await videoShell.requestFullscreen();
      }
    } catch {
      trackEvent('video_fullscreen_error');
    }
  });

  document.addEventListener('fullscreenchange', () => {
    const isFullscreen = document.fullscreenElement === videoShell;
    fullscreenToggle.setAttribute('aria-label', isFullscreen ? 'Sair da tela cheia' : 'Exibir em tela cheia');
    fullscreenToggle.querySelector('span').textContent = isFullscreen ? '×' : '□';
  });

  retryButton.addEventListener('click', () => window.location.reload());

  whatsAppCtas.forEach((cta) => {
    cta.addEventListener('click', (event) => {
      if (!isComplete) {
        event.preventDefault();
        return;
      }

      trackEvent('whatsapp_click', {
        placement: cta.closest('section')?.id || cta.closest('section')?.className || 'unknown'
      });
    });
  });

  setupInventory();

  try {
    if (localStorage.getItem(completionStorageKey) === '1') {
      unlockWhatsApp({ restored: true });
    }
  } catch {
    trackEvent('completion_storage_error');
  }

  loadYouTubeApi();
})();
