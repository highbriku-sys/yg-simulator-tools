let cardIdCounter = 1;
let draggedCard = null;
let selectedCard = null;

let quickSaveSnapshot = null;

let currentDeckCardsMaster = [];
let historyRecords = [];
let undoStack = [];
let redoStack = [];

let replayState = {
  isPlaying: false,
  currentIndex: -1,
  timer: null,
  isAnimating: false
};

let isDrollActive = false;
let isAttractorActive = false;

let isReplaceMode = false;
let replaceTargetCard = null;

// ============================
// 確率シミュレーター状態管理
// ============================
const probState = {
  turnHandSize: 5, // 5: 先攻, 6: 後攻
  groups: [
    { id: 'g1', name: 'カード群1', color: '#ef4444', cards: new Set() },
    { id: 'g2', name: 'カード群2', color: '#3b82f6', cards: new Set() }
  ],
  activeGroupId: 'g1',
  conditions: [
    { id: 'c1', label: '条件1', type: 'a', targetGroup: 'g1' },
    { id: 'c2', label: '条件2', type: 'b', targetGroup: 'g2' },
    { id: 'c3', label: '条件3', type: 'c', selectedConditions: ['c1', 'c2'] }
  ]
};

function showToast(message) {
  const toast = document.getElementById('field-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
  }, 2200);
}

function getZoneDisplayName(element) {
  if (!element) return '不明';
  const target = element.closest('.drop-target') || element;
  return target.getAttribute('data-name-label') || target.getAttribute('data-zone') || '枠';
}

function animateCardSlide(card, targetContainer, callback) {
  if (!card || !targetContainer) {
    if (callback) callback();
    return;
  }

  const firstRect = card.getBoundingClientRect();
  targetContainer.appendChild(card);
  updateFieldAndPoolLayout();

  const lastRect = card.getBoundingClientRect();
  const deltaX = firstRect.left - lastRect.left;
  const deltaY = firstRect.top - lastRect.top;

  if (Math.abs(deltaX) < 2 && Math.abs(deltaY) < 2) {
    if (callback) callback();
    return;
  }

  card.style.transition = 'none';
  card.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
  card.style.zIndex = '99999';

  const speedMs = parseInt(document.getElementById('replay-speed')?.value, 10) || 600;
  const animDuration = Math.min(0.35, Math.max(0.18, (speedMs / 1000) * 0.7));

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      card.style.transition = `transform ${animDuration}s cubic-bezier(0.2, 0.8, 0.2, 1)`;
      card.style.transform = 'translate(0px, 0px)';

      const onTransitionEnd = () => {
        card.removeEventListener('transitionend', onTransitionEnd);
        card.style.transition = '';
        card.style.transform = '';
        card.style.zIndex = '';
        updateFieldAndPoolLayout();
        if (callback) callback();
      };

      card.addEventListener('transitionend', onTransitionEnd, { once: true });
    });
  });
}

function updateCountersAndLogView() {
  let summonCount = 0;
  let searchCount = 0;
  let fuwarosCount = 0;

  const targetRecords = replayState.currentIndex === -1 ? historyRecords : historyRecords.slice(0, replayState.currentIndex + 1);

  targetRecords.forEach(rec => {
    if (rec.type === 'move') {
      const toEl = document.getElementById(rec.toZoneId);
      const toZoneType = toEl ? toEl.getAttribute('data-zone-type') : '';
      const fromEl = document.getElementById(rec.fromZoneId);
      const fromZone = fromEl ? fromEl.getAttribute('data-zone') : '';
      const toZone = toEl ? toEl.getAttribute('data-zone') : '';

      if (toZoneType === 'monster') {
        summonCount++;
        if (fromZone === 'deck' || fromZone === 'extra') {
          fuwarosCount++;
        }
      }
      if (fromZone === 'deck' && toZone === 'hand') searchCount++;
    }
  });

  document.getElementById('count-summon').textContent = summonCount;
  document.getElementById('count-search').textContent = searchCount;
  const fuwarosEl = document.getElementById('count-fuwaros');
  if (fuwarosEl) fuwarosEl.textContent = fuwarosCount;

  const logList = document.getElementById('log-list');
  logList.innerHTML = '';

  if (historyRecords.length === 0) {
    logList.innerHTML = '<div class="log-empty-msg">操作を行うとここにログが記録されます</div>';
    return;
  }

  historyRecords.forEach((rec, idx) => {
    const item = document.createElement('div');
    item.classList.add('log-item');
    if (replayState.currentIndex === idx) {
      item.classList.add('active-step');
    }

    if (rec.type === 'restriction') {
      item.classList.add('log-restriction');
      const badge = rec.active ? '<span class="log-badge-on">[ON]</span>' : '<span class="log-badge-off">[OFF]</span>';
      item.innerHTML = `<span class="log-num">[${rec.step}]</span>⚠ 効果: ${rec.title}${badge}`;
    } else {
      item.innerHTML = `<span class="log-num">[${rec.step}]</span><span class="log-from">${rec.fromName}</span><span class="log-arrow">➔</span><span class="log-to">${rec.toName}</span>:<span class="log-name">${rec.cardName}</span>`;
    }
    logList.appendChild(item);
  });

  if (replayState.currentIndex >= 0) {
    const activeEl = logList.querySelector('.active-step');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } else {
    logList.scrollTop = logList.scrollHeight;
  }

  document.getElementById('btn-undo').disabled = (undoStack.length === 0);
  document.getElementById('btn-redo').disabled = (redoStack.length === 0);
}

function resetLogsAndCounters() {
  historyRecords = [];
  undoStack = [];
  redoStack = [];
  stopReplay();
  replayState.currentIndex = -1;
  updateCountersAndLogView();
}

function setRestrictionState(restrictionKey, isActive, showNotification = true) {
  if (restrictionKey === 'droll') {
    isDrollActive = isActive;
    document.getElementById('chk-droll').checked = isActive;
    document.getElementById('label-droll').classList.toggle('active', isActive);
    if (showNotification) {
      showToast(isActive ? 'ドロール＆ロックバード 効果を適用' : 'ドロール＆ロックバード 効果を解除');
    }
  } else if (restrictionKey === 'attractor') {
    isAttractorActive = isActive;
    document.getElementById('chk-attractor').checked = isActive;
    document.getElementById('label-attractor').classList.toggle('active', isActive);
    
    const fieldArea = document.getElementById('field-area');
    if (fieldArea) {
      fieldArea.classList.toggle('attractor-active', isActive);
    }
    setTimeout(updateFieldAndPoolLayout, 300);

    if (showNotification) {
      showToast(isActive ? 'ディメンション・アトラクター 効果を適用 (除外拡大)' : 'ディメンション・アトラクター 効果を解除');
    }
  }
}

function recordRestrictionToggle(restrictionKey, isActive) {
  stopReplay();
  const title = restrictionKey === 'droll' ? 'ドロール＆ロックバード' : 'ディメンション・アトラクター';
  setRestrictionState(restrictionKey, isActive, true);

  const stepRecord = {
    type: 'restriction',
    step: historyRecords.length + 1,
    restrictionKey: restrictionKey,
    title: title,
    active: isActive
  };

  historyRecords.push(stepRecord);
  undoStack.push(stepRecord);
  redoStack = [];
  replayState.currentIndex = historyRecords.length - 1;

  updateCountersAndLogView();
}

function recordAndExecuteMove(card, toElement, isUndoRedo = false, useAnimation = false) {
  if (!card || !toElement) return false;

  let actualDropTarget = toElement;
  if (toElement.classList.contains('pool-group')) {
    actualDropTarget = toElement.querySelector('.pool-list');
  }

  const originParent = card.parentElement;
  if (!originParent || originParent === actualDropTarget) return false;

  const fromZone = originParent.getAttribute('data-zone') || '';
  let toZone = actualDropTarget.getAttribute('data-zone') || '';

  if (!isUndoRedo) {
    if (isDrollActive && fromZone === 'deck' && toZone === 'hand') {
      showToast('【効果適用中】ドロール：デッキから手札に加えられません');
      clearSelectedCard();
      return false;
    }
    if (isAttractorActive && toZone === 'graveyard') {
      const banishedSlot = document.getElementById('banished-slot');
      if (banishedSlot) {
        actualDropTarget = banishedSlot;
        toZone = 'banished';
        showToast('【効果適用中】アトラクター：墓地行きカードが除外されました');
      }
    }
  }

  const zoneType = actualDropTarget.getAttribute('data-zone-type');
  if (zoneType === 'single') {
    const existingCards = actualDropTarget.querySelectorAll('.sim-card');
    const hasOtherCard = Array.from(existingCards).some(c => c !== card);
    if (hasOtherCard) return false;
  }

  const isFaceDownBefore = card.classList.contains('face-down');
  if (!isFaceDownAllowedZone(actualDropTarget)) {
    card.classList.remove('face-down');
  }
  const isFaceDownAfter = card.classList.contains('face-down');

  const stepRecord = {
    type: 'move',
    step: historyRecords.length + 1,
    cardId: card.id,
    cardName: card.getAttribute('data-name') || 'カード',
    fromZoneId: originParent.id,
    toZoneId: actualDropTarget.id,
    fromName: getZoneDisplayName(originParent),
    toName: getZoneDisplayName(actualDropTarget),
    isFaceDownBefore: isFaceDownBefore,
    isFaceDownAfter: isFaceDownAfter
  };

  if (!isUndoRedo) {
    historyRecords.push(stepRecord);
    undoStack.push(stepRecord);
    redoStack = [];
    replayState.currentIndex = historyRecords.length - 1;
  }

  clearSelectedCard();

  if (useAnimation) {
    animateCardSlide(card, actualDropTarget, () => {
      updateCountersAndLogView();
    });
  } else {
    actualDropTarget.appendChild(card);
    updateFieldAndPoolLayout();
    updateCountersAndLogView();
  }

  return true;
}

function executeUndo() {
  if (undoStack.length === 0) return;
  stopReplay();

  const action = undoStack.pop();

  if (action.type === 'restriction') {
    setRestrictionState(action.restrictionKey, !action.active, true);
    redoStack.push(action);
    historyRecords.pop();
    replayState.currentIndex = historyRecords.length - 1;
    updateCountersAndLogView();
  } else {
    const card = document.getElementById(action.cardId);
    const fromContainer = document.getElementById(action.fromZoneId);

    if (card && fromContainer) {
      if (action.isFaceDownBefore) card.classList.add('face-down');
      else card.classList.remove('face-down');

      redoStack.push(action);
      historyRecords.pop();
      replayState.currentIndex = historyRecords.length - 1;

      clearSelectedCard();
      animateCardSlide(card, fromContainer, () => {
        updateCountersAndLogView();
      });
    }
  }
}

function executeRedo() {
  if (redoStack.length === 0) return;
  stopReplay();

  const action = redoStack.pop();

  if (action.type === 'restriction') {
    setRestrictionState(action.restrictionKey, action.active, true);
    undoStack.push(action);
    historyRecords.push(action);
    replayState.currentIndex = historyRecords.length - 1;
    updateCountersAndLogView();
  } else {
    const card = document.getElementById(action.cardId);
    const toContainer = document.getElementById(action.toZoneId);

    if (card && toContainer) {
      if (action.isFaceDownAfter) card.classList.add('face-down');
      else card.classList.remove('face-down');

      undoStack.push(action);
      historyRecords.push(action);
      replayState.currentIndex = historyRecords.length - 1;

      clearSelectedCard();
      animateCardSlide(card, toContainer, () => {
        updateCountersAndLogView();
      });
    }
  }
}

function resetBoardToStepZero() {
  executeResetAll();
  setRestrictionState('droll', false, false);
  setRestrictionState('attractor', false, false);
  replayState.currentIndex = -1;
  updateFieldAndPoolLayout();
  updateCountersAndLogView();
}

function stepForward(callback) {
  if (replayState.currentIndex >= historyRecords.length - 1) {
    stopReplay();
    if (callback) callback(false);
    return false;
  }

  replayState.currentIndex++;
  const rec = historyRecords[replayState.currentIndex];

  if (rec.type === 'restriction') {
    setRestrictionState(rec.restrictionKey, rec.active, true);
    updateCountersAndLogView();
    if (callback) callback(true);
  } else {
    const card = document.getElementById(rec.cardId);
    const toContainer = document.getElementById(rec.toZoneId);

    if (card && toContainer) {
      if (rec.isFaceDownAfter) card.classList.add('face-down');
      else card.classList.remove('face-down');

      replayState.isAnimating = true;
      animateCardSlide(card, toContainer, () => {
        replayState.isAnimating = false;
        updateCountersAndLogView();
        if (callback) callback(true);
      });
    } else {
      if (callback) callback(true);
    }
  }
  return true;
}

function stepBackward(callback) {
  if (replayState.currentIndex < 0) {
    if (callback) callback(false);
    return false;
  }

  const rec = historyRecords[replayState.currentIndex];

  if (rec.type === 'restriction') {
    setRestrictionState(rec.restrictionKey, !rec.active, true);
    replayState.currentIndex--;
    updateCountersAndLogView();
    if (callback) callback(true);
  } else {
    const card = document.getElementById(rec.cardId);
    const fromContainer = document.getElementById(rec.fromZoneId);

    if (card && fromContainer) {
      if (rec.isFaceDownBefore) card.classList.add('face-down');
      else card.classList.remove('face-down');

      replayState.isAnimating = true;
      animateCardSlide(card, fromContainer, () => {
        replayState.isAnimating = false;
        updateCountersAndLogView();
        if (callback) callback(true);
      });
    }
    replayState.currentIndex--;
  }
  return true;
}

function toggleAutoReplay() {
  if (replayState.isPlaying) {
    stopReplay();
  } else {
    startReplay();
  }
}

function startReplay() {
  if (historyRecords.length === 0) {
    alert('再生する展開ログがありません。');
    return;
  }

  if (replayState.currentIndex >= historyRecords.length - 1) {
    resetBoardToStepZero();
  }

  replayState.isPlaying = true;
  const playBtn = document.getElementById('btn-replay-toggle');
  playBtn.textContent = '⏸ 停止';
  playBtn.classList.add('playing');

  runReplayLoop();
}

function runReplayLoop() {
  if (!replayState.isPlaying) return;

  const speed = parseInt(document.getElementById('replay-speed').value, 10) || 600;

  stepForward((hasNext) => {
    if (hasNext && replayState.isPlaying) {
      replayState.timer = setTimeout(runReplayLoop, speed);
    } else {
      stopReplay();
    }
  });
}

function stopReplay() {
  replayState.isPlaying = false;
  if (replayState.timer) {
    clearTimeout(replayState.timer);
    replayState.timer = null;
  }
  const playBtn = document.getElementById('btn-replay-toggle');
  if (playBtn) {
    playBtn.textContent = '▶ 再生';
    playBtn.classList.remove('playing');
  }
}

function exportDeckAndLogJson() {
  if (currentDeckCardsMaster.length === 0) {
    alert('エクスポートするデッキ情報がありません。デッキを読み込んでから実行してください。');
    return;
  }

  const currentMaster = currentDeckCardsMaster.map(m => {
    const cardEl = document.getElementById(`card-${m.id}`);
    const name = cardEl ? cardEl.getAttribute('data-name') : m.name;
    const typeClass = cardEl ? (cardEl.getAttribute('data-type-class') || m.typeClass) : m.typeClass;
    return { ...m, name, typeClass };
  });

  const exportData = {
    version: "1.2",
    exportDate: new Date().toISOString(),
    deckCards: currentMaster,
    historyRecords: historyRecords,
    restrictions: {
      droll: isDrollActive,
      attractor: isAttractorActive
    }
  };

  const jsonStr = JSON.stringify(exportData, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = `duel_combo_log_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('展開ログファイル (.json) をダウンロードしました！');
}

function importDeckAndLogJson(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.deckCards || !Array.isArray(data.deckCards)) {
        throw new Error('不正なファイル形式です。');
      }

      const deckData = { main: [], extra: [], side: [] };
      data.deckCards.forEach(c => {
        const item = {
          id: c.id,
          name: c.name,
          src: c.imgSrc,
          typeClass: c.typeClass || 'card-type-monster-effect',
          initialZone: c.initialZone,
          initialIndex: c.initialIndex
        };
        if (c.initialZone === 'deck-pool') deckData.main.push(item);
        else if (c.initialZone === 'extra-pool') deckData.extra.push(item);
        else deckData.side.push(item);
      });

      applyStructuredDeckData(deckData);

      historyRecords = data.historyRecords || [];
      undoStack = [...historyRecords];
      redoStack = [];

      resetBoardToStepZero();
      alert(`展開ログを読み込みました！\nカード枚数: ${data.deckCards.length}枚 / 展開手順: ${historyRecords.length}手\n「▶ 再生」ボタンでスライドアニメーション再生できます。`);
    } catch (err) {
      console.error(err);
      alert('ファイルの読み込みに失敗しました。正しいJSONファイルを選択してください。');
    }
  };
  reader.readAsText(file);
}

function isFaceDownAllowedZone(element) {
  if (!element) return false;
  const targetSlot = element.closest('.drop-target');
  if (!targetSlot) return false;

  const zone = targetSlot.getAttribute('data-zone') || '';
  const zoneType = targetSlot.getAttribute('data-zone-type') || '';

  if (zoneType === 'monster' || zoneType === 'single' || zone === 'banished') {
    return true;
  }
  return false;
}

// フリー、除外、墓地ゾーンの並列＆動的スタックレイアウト計算
function layoutSideStack(slot, cards) {
  const W = slot.clientWidth || 90;
  const H = slot.clientHeight || 105;
  const total = cards.length;
  if (total === 0) return;

  const cardW = 68;
  const cardH = 99;
  const padding = 6;
  const labelSpace = 20;
  const usableW = Math.max(cardW, W - padding * 2);
  const usableH = Math.max(cardH, H - padding * 2 - labelSpace);

  const cols = Math.max(1, Math.floor((usableW + 4) / (cardW + 4)));
  const rows = Math.max(1, Math.floor((usableH + 4) / (cardH + 4)));
  const capacity = cols * rows;

  if (total <= capacity) {
    const gapX = cols > 1 ? (usableW - cols * cardW) / (cols - 1) : (usableW - cardW) / 2;
    const gapY = 4;
    cards.forEach((card, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      card.style.position = 'absolute';
      const leftPos = cols > 1 ? padding + c * (cardW + gapX) : padding + gapX;
      card.style.left = `${leftPos}px`;
      card.style.top = `${padding + r * (cardH + gapY)}px`;
      if (!card.classList.contains('selected-card') && card.style.zIndex !== '99999') {
        card.style.zIndex = idx + 1;
      }
    });
  } else {
    const colCounts = new Array(cols).fill(0);
    const colPlacements = [];
    cards.forEach((card, idx) => {
      const c = idx % cols;
      colPlacements.push({ c, rIndex: colCounts[c] });
      colCounts[c]++;
    });

    const gapX = cols > 1 ? (usableW - cols * cardW) / (cols - 1) : (usableW - cardW) / 2;

    cards.forEach((card, idx) => {
      const { c, rIndex } = colPlacements[idx];
      const countInCol = colCounts[c];
      let topPos = padding;
      if (countInCol > 1) {
        const stepY = Math.min(cardH + 4, (usableH - cardH) / (countInCol - 1));
        topPos = padding + rIndex * stepY;
      }
      const leftPos = cols > 1 ? padding + c * (cardW + gapX) : padding + gapX;

      card.style.position = 'absolute';
      card.style.left = `${leftPos}px`;
      card.style.top = `${topPos}px`;
      if (!card.classList.contains('selected-card') && card.style.zIndex !== '99999') {
        card.style.zIndex = idx + 1;
      }
    });
  }
}

function updateFieldAndPoolLayout() {
  const countTargets = [
    { zoneId: 'hand-pool', countId: 'count-hand' },
    { zoneId: 'extra-pool', countId: 'count-extra' },
    { zoneId: 'deck-pool', countId: 'count-deck' },
    { zoneId: 'candidate-pool', countId: 'count-candidate' },
    { zoneId: 'free-slot', countId: 'count-free' },
    { zoneId: 'graveyard-slot', countId: 'count-graveyard' },
    { zoneId: 'banished-slot', countId: 'count-banished' }
  ];

  countTargets.forEach(target => {
    const el = document.getElementById(target.zoneId);
    const badge = document.getElementById(target.countId);
    if (el && badge) {
      const cardCount = el.querySelectorAll('.sim-card').length;
      badge.textContent = cardCount;
    }
  });

  const allSlots = document.querySelectorAll('.card-slot, .large-side-slot, .wide-side-slot');
  allSlots.forEach(slot => {
    const cards = Array.from(slot.querySelectorAll('.sim-card'));
    const zoneType = slot.getAttribute('data-zone-type');

    if (zoneType === 'side-stack') {
      layoutSideStack(slot, cards);
    } else if (zoneType === 'monster') {
      // モンスター・EXゾーン: 最新カードが中央(基準)、下層カード(素材)が右斜め下にずれる
      cards.forEach((card, index) => {
        card.style.position = 'absolute';
        if (!card.classList.contains('selected-card') && card.style.zIndex !== '99999') {
          card.style.zIndex = index + 1;
        }

        const reverseIndex = (cards.length - 1) - index;
        const offset = reverseIndex * 8;
        card.style.top = `${2 + offset}px`;
        card.style.left = `${2 + offset}px`;
      });
    } else {
      // 単一配置ゾーン
      cards.forEach((card, index) => {
        card.style.position = 'absolute';
        if (!card.classList.contains('selected-card') && card.style.zIndex !== '99999') {
          card.style.zIndex = index + 1;
        }
        card.style.top = '2px';
        card.style.left = '2px';
      });
    }
  });

  const pools = document.querySelectorAll('.pool-list');
  pools.forEach(pool => {
    const cards = pool.querySelectorAll('.sim-card');
    cards.forEach(card => {
      card.style.position = 'relative';
      card.style.top = '0';
      card.style.left = '0';
      if (!card.classList.contains('selected-card') && card.style.zIndex !== '99999') {
        card.style.zIndex = '1';
      }
    });
  });
}

function clearSelectedCard() {
  if (selectedCard) {
    selectedCard.classList.remove('selected-card');
    selectedCard = null;
    updateFieldAndPoolLayout();
  }
}

function createCardElement({ id, name, typeClass, imgSrc, initialZone, initialIndex }) {
  const card = document.createElement('div');
  card.classList.add('sim-card');
  card.id = `card-${id}`;
  card.setAttribute('draggable', 'true');
  card.setAttribute('data-id', id);
  card.setAttribute('data-name', name || '');
  if (typeClass) card.setAttribute('data-type-class', typeClass);
  if (initialZone) card.setAttribute('data-initial-zone', initialZone);
  if (initialIndex !== undefined) card.setAttribute('data-initial-index', initialIndex);

  if (imgSrc) {
    const img = document.createElement('img');
    img.src = imgSrc;
    img.alt = name || 'card';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    card.appendChild(img);
  } else {
    card.classList.add('proxy', typeClass || 'card-type-monster-effect');
    const title = document.createElement('div');
    title.classList.add('proxy-title');
    title.textContent = name;
    card.appendChild(title);
  }

  card.addEventListener('dragstart', (e) => {
    if (isReplaceMode) return;
    stopReplay();
    e.stopPropagation();
    clearSelectedCard();
    draggedCard = card;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });

  card.addEventListener('dragend', () => {
    draggedCard = null;
    card.classList.remove('dragging');
    updateFieldAndPoolLayout();
  });

  card.addEventListener('click', (e) => {
    e.stopPropagation();

    if (isReplaceMode) {
      if (!card.classList.contains('proxy')) {
        showToast('変更できるのはプロキシカードのみです');
        return;
      }
      setReplaceTargetFromCard(card);
      return;
    }

    if (selectedCard && selectedCard !== card) {
      const targetZone = card.closest('.drop-target');
      if (targetZone) {
        stopReplay();
        recordAndExecuteMove(selectedCard, targetZone, false, true);
        return;
      }
    }

    if (selectedCard === card) {
      clearSelectedCard();
    } else {
      clearSelectedCard();
      selectedCard = card;
      card.classList.add('selected-card');
    }
  });

  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (isFaceDownAllowedZone(card.parentElement)) {
      card.classList.toggle('face-down');
    }
  });

  return card;
}

function setupDropTargets() {
  const dropTargets = document.querySelectorAll('.drop-target, .pool-group');

  dropTargets.forEach(target => {
    target.addEventListener('dragover', (e) => {
      e.preventDefault();
      const actualTarget = target.classList.contains('pool-group') ? target.querySelector('.pool-list') : target;
      const zoneType = actualTarget.getAttribute('data-zone-type');
      
      if (zoneType === 'single') {
        const existingCards = actualDropTarget.querySelectorAll('.sim-card');
        const hasOtherCard = Array.from(existingCards).some(c => c !== draggedCard);
        if (hasOtherCard) {
          e.dataTransfer.dropEffect = 'none';
          return;
        }
      }

      e.dataTransfer.dropEffect = 'move';
      target.classList.add('drag-over');
    });

    target.addEventListener('dragleave', () => {
      target.classList.remove('drag-over');
    });

    target.addEventListener('drop', (e) => {
      e.preventDefault();
      target.classList.remove('drag-over');
      if (draggedCard) {
        stopReplay();
        recordAndExecuteMove(draggedCard, target, false, false);
      }
    });

    target.addEventListener('click', (e) => {
      if (isReplaceMode) return;
      if (selectedCard) {
        stopReplay();
        recordAndExecuteMove(selectedCard, target, false, true);
      }
    });
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.sim-card') && !e.target.closest('.drop-target') && !e.target.closest('.pool-group')) {
      clearSelectedCard();
    }
  });

  document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('#main-container')) {
      e.preventDefault();
    }
  });
}

function executeQuickSave() {
  const allContainers = document.querySelectorAll('.drop-target');
  const snapshot = [];

  allContainers.forEach(container => {
    const containerId = container.id;
    const cards = Array.from(container.querySelectorAll('.sim-card'));

    cards.forEach(card => {
      snapshot.push({
        cardId: card.id,
        containerId: containerId,
        isFaceDown: card.classList.contains('face-down')
      });
    });
  });

  quickSaveSnapshot = {
    cards: snapshot,
    droll: isDrollActive,
    attractor: isAttractorActive
  };

  const btnLoad = document.getElementById('btn-quick-load');
  const statusText = document.getElementById('save-status-text');
  if (btnLoad) btnLoad.disabled = false;
  if (statusText) {
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
    statusText.textContent = `保存済み (${timeStr})`;
    statusText.style.color = '#4ade80';
  }
}

function executeQuickLoad() {
  if (!quickSaveSnapshot) return;

  clearSelectedCard();
  stopReplay();

  quickSaveSnapshot.cards.forEach(item => {
    const card = document.getElementById(item.cardId);
    const container = document.getElementById(item.containerId);

    if (card && container) {
      if (item.isFaceDown) {
        card.classList.add('face-down');
      } else {
        card.classList.remove('face-down');
      }
      container.appendChild(card);
    }
  });

  if (quickSaveSnapshot.droll !== undefined) {
    setRestrictionState('droll', quickSaveSnapshot.droll, false);
  }
  if (quickSaveSnapshot.attractor !== undefined) {
    setRestrictionState('attractor', quickSaveSnapshot.attractor, false);
  }

  updateFieldAndPoolLayout();
}

function executeResetAll() {
  clearSelectedCard();
  cancelReplaceMode();
  stopReplay();

  const allCards = Array.from(document.querySelectorAll('.sim-card'));
  allCards.sort((a, b) => {
    const idxA = parseInt(a.getAttribute('data-initial-index') || '0', 10);
    const idxB = parseInt(b.getAttribute('data-initial-index') || '0', 10);
    return idxA - idxB;
  });

  allCards.forEach(card => {
    card.classList.remove('face-down');
    const initialZone = card.getAttribute('data-initial-zone') || 'deck-pool';
    const targetPool = document.getElementById(initialZone) || document.getElementById('deck-pool');
    targetPool.appendChild(card);
  });

  updateFieldAndPoolLayout();
}

function executeGameStartDraw5() {
  executeResetAll();
  resetLogsAndCounters();
  setRestrictionState('droll', false, false);
  setRestrictionState('attractor', false, false);

  const deckPool = document.getElementById('deck-pool');
  const handPool = document.getElementById('hand-pool');

  const deckCards = Array.from(deckPool.querySelectorAll('.sim-card'));
  if (deckCards.length === 0) {
    alert('メインデッキにカードがありません。');
    return;
  }

  const drawCount = Math.min(5, deckCards.length);
  const indices = Array.from({ length: deckCards.length }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const chosenIndices = new Set(indices.slice(0, drawCount));

  const cardsToDraw = deckCards.filter((_, idx) => chosenIndices.has(idx));
  cardsToDraw.forEach(card => {
    card.classList.remove('face-down');
    handPool.appendChild(card);
  });

  updateFieldAndPoolLayout();
  updateCountersAndLogView();
}

function applyStructuredDeckData(deckData) {
  const deckPool = document.getElementById('deck-pool');
  const extraPool = document.getElementById('extra-pool');
  const candidatePool = document.getElementById('candidate-pool');

  deckPool.innerHTML = '';
  extraPool.innerHTML = '';
  candidatePool.innerHTML = '';
  resetLogsAndCounters();

  currentDeckCardsMaster = [];

  const main = deckData.main || [];
  const extra = deckData.extra || [];
  const side = deckData.side || [];

  main.forEach((item, idx) => {
    const cardId = item.id || `main-${idx + 1}`;
    const typeClass = item.typeClass || 'card-type-monster-effect';
    const cardObj = {
      id: cardId,
      name: item.name,
      imgSrc: item.src || null,
      typeClass: typeClass,
      initialZone: 'deck-pool',
      initialIndex: item.initialIndex !== undefined ? item.initialIndex : idx + 1
    };
    currentDeckCardsMaster.push(cardObj);
    const card = createCardElement(cardObj);
    deckPool.appendChild(card);
  });

  extra.forEach((item, idx) => {
    const cardId = item.id || `ex-${idx + 1}`;
    const typeClass = item.typeClass || 'card-type-monster-fusion';
    const cardObj = {
      id: cardId,
      name: item.name,
      imgSrc: item.src || null,
      typeClass: typeClass,
      initialZone: 'extra-pool',
      initialIndex: item.initialIndex !== undefined ? item.initialIndex : 1000 + (idx + 1)
    };
    currentDeckCardsMaster.push(cardObj);
    const card = createCardElement(cardObj);
    extraPool.appendChild(card);
  });

  side.forEach((item, idx) => {
    const cardId = item.id || `side-${idx + 1}`;
    const typeClass = item.typeClass || 'card-type-monster-effect';
    const cardObj = {
      id: cardId,
      name: item.name,
      imgSrc: item.src || null,
      typeClass: typeClass,
      initialZone: 'candidate-pool',
      initialIndex: item.initialIndex !== undefined ? item.initialIndex : 2000 + (idx + 1)
    };
    currentDeckCardsMaster.push(cardObj);
    const card = createCardElement(cardObj);
    candidatePool.appendChild(card);
  });

  updateFieldAndPoolLayout();
}

function checkUrlHashImport() {
  if (window.location.hash.startsWith('#deck=')) {
    try {
      const rawJson = decodeURIComponent(window.location.hash.replace('#deck=', ''));
      const deckData = JSON.parse(rawJson);
      applyStructuredDeckData(deckData);
      history.replaceState(null, null, ' ');
      alert(`デッキ情報を読み込みました！\nメイン: ${deckData.main.length}枚 / EX: ${deckData.extra.length}枚 / サイド: ${deckData.side.length}枚`);
    } catch (e) {
      console.error('インポート解析失敗:', e);
    }
  }
}

function startReplaceMode() {
  isReplaceMode = true;
  replaceTargetCard = null;
  clearSelectedCard();

  document.body.classList.add('selecting-for-replace');
  document.getElementById('replace-inactive-view').style.display = 'none';
  document.getElementById('replace-active-view').style.display = 'flex';

  document.getElementById('replace-step-text').innerHTML = '① 盤面の<strong>プロキシカードをクリック</strong>してください';
  document.getElementById('replace-preview-slot').innerHTML = '<span class="preview-placeholder">未選択</span>';
  document.getElementById('replace-selected-name').textContent = '未選択';

  const newNameInput = document.getElementById('replace-new-name-input');
  newNameInput.value = '';
  newNameInput.disabled = true;

  document.getElementById('btn-execute-replace').disabled = true;
}

function cancelReplaceMode() {
  isReplaceMode = false;
  replaceTargetCard = null;
  document.body.classList.remove('selecting-for-replace');
  document.getElementById('replace-active-view').style.display = 'none';
  document.getElementById('replace-inactive-view').style.display = 'block';
}

function setReplaceTargetFromCard(card) {
  replaceTargetCard = card;
  const currentName = card.getAttribute('data-name') || 'カード';

  const previewSlot = document.getElementById('replace-preview-slot');
  previewSlot.innerHTML = '';
  const clone = card.cloneNode(true);
  clone.style.position = 'relative';
  clone.style.top = '0';
  clone.style.left = '0';
  clone.style.width = '100%';
  clone.style.height = '100%';
  clone.classList.remove('selected-card', 'dragging');
  previewSlot.appendChild(clone);

  document.getElementById('replace-selected-name').textContent = currentName;
  document.getElementById('replace-step-text').innerHTML = '② <strong>新しい名称を入力</strong>し、「変更実行」を押してください';

  const newNameInput = document.getElementById('replace-new-name-input');
  newNameInput.disabled = false;
  newNameInput.focus();

  document.getElementById('btn-execute-replace').disabled = false;
}

function executeInlineReplace() {
  if (!replaceTargetCard) return;

  const oldName = replaceTargetCard.getAttribute('data-name') || '';
  const newNameInput = document.getElementById('replace-new-name-input');
  const newName = newNameInput.value.trim();

  if (!newName) {
    alert('新しいカード名を入力してください。');
    return;
  }

  historyRecords.forEach(record => {
    if (record.cardName && (record.cardName === oldName || record.cardName.includes(oldName))) {
      record.cardName = record.cardName.replace(oldName, newName);
    }
  });

  const allCards = document.querySelectorAll('.sim-card.proxy');
  allCards.forEach(card => {
    const name = card.getAttribute('data-name') || '';
    if (name === oldName || name.includes(oldName)) {
      const updated = name.replace(oldName, newName);
      card.setAttribute('data-name', updated);

      const proxyTitle = card.querySelector('.proxy-title');
      if (proxyTitle) {
        proxyTitle.textContent = updated;
      }
    }
  });

  updateCountersAndLogView();
  cancelReplaceMode();
  showToast(`プロキシ名を「${newName}」に変更しました`);
}

// ============================================================
// 📊 初手確率シミュレーター (モンテカルロ厳密判定エンジン)
// ============================================================

function getUniqueMainDeckCards() {
  const deckPool = document.getElementById('deck-pool');
  const cards = Array.from(deckPool.querySelectorAll('.sim-card'));
  const map = new Map();

  cards.forEach(card => {
    const name = card.getAttribute('data-name') || 'カード';
    const imgSrc = card.querySelector('img')?.getAttribute('src') || null;
    const typeClass = card.getAttribute('data-type-class') || 'card-type-monster-effect';

    if (!map.has(name)) {
      map.set(name, {
        name: name,
        imgSrc: imgSrc,
        typeClass: typeClass,
        count: 0
      });
    }
    map.get(name).count++;
  });

  return Array.from(map.values());
}

function getAllDeckCardNames() {
  const deckPool = document.getElementById('deck-pool');
  const cards = Array.from(deckPool.querySelectorAll('.sim-card'));
  return cards.map(c => c.getAttribute('data-name') || 'カード');
}

function renderProbModal() {
  const uniqueCards = getUniqueMainDeckCards();
  const groupTabsContainer = document.getElementById('prob-group-tabs');
  const deckPicker = document.getElementById('prob-deck-picker');

  groupTabsContainer.innerHTML = '';
  probState.groups.forEach(g => {
    const btn = document.createElement('button');
    btn.className = `prob-tab-btn ${probState.activeGroupId === g.id ? 'active' : ''}`;
    btn.setAttribute('data-group-id', g.id);
    btn.innerHTML = `
      <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background-color:${g.color};"></span>
      <span class="tab-name-text">${g.name}</span> (${g.cards.size})
    `;
    btn.addEventListener('click', () => {
      probState.activeGroupId = g.id;
      renderProbModal();
    });
    groupTabsContainer.appendChild(btn);
  });

  const activeGroup = probState.groups.find(g => g.id === probState.activeGroupId) || probState.groups[0];
  if (!activeGroup) return;

  const guideEl = document.getElementById('prob-group-guide');
  guideEl.innerHTML = `
    <div class="prob-group-edit-row">
      <span style="color:#94a3b8;font-size:0.78rem;">群の名称:</span>
      <input type="text" id="prob-active-group-name" class="prob-group-input" value="${activeGroup.name}" style="border-color:${activeGroup.color};">
      <span class="guide-sub">（カード画像をクリックして登録／解除）</span>
    </div>
  `;

  const nameInput = document.getElementById('prob-active-group-name');
  nameInput?.addEventListener('input', (e) => {
    activeGroup.name = e.target.value.trim() || '無名群';
    const tabNameEl = groupTabsContainer.querySelector(`[data-group-id="${activeGroup.id}"] .tab-name-text`);
    if (tabNameEl) tabNameEl.textContent = activeGroup.name;
    calculateAndRenderProbabilities();
  });

  deckPicker.innerHTML = '';
  if (uniqueCards.length === 0) {
    deckPicker.innerHTML = '<div style="color:#64748b;font-size:0.8rem;grid-column:1/-1;text-align:center;padding:20px;">メインデッキにカードがありません</div>';
  } else {
    uniqueCards.forEach(c => {
      const cardEl = document.createElement('div');
      cardEl.className = 'prob-card-item';
      
      const inActiveGroup = activeGroup.cards.has(c.name);
      if (inActiveGroup) {
        cardEl.style.outline = `2px solid ${activeGroup.color}`;
      }

      if (c.imgSrc) {
        cardEl.innerHTML = `<img src="${c.imgSrc}" alt="${c.name}"><span class="prob-card-count-badge">×${c.count}</span>`;
      } else {
        cardEl.classList.add(c.typeClass);
        cardEl.innerHTML = `<div style="font-size:0.6rem;color:#fff;padding:2px;text-align:center;">${c.name}</div><span class="prob-card-count-badge">×${c.count}</span>`;
      }

      const tagsEl = document.createElement('div');
      tagsEl.className = 'prob-card-tags';
      probState.groups.forEach(g => {
        if (g.cards.has(c.name)) {
          const pill = document.createElement('span');
          pill.className = 'prob-tag-pill';
          pill.style.backgroundColor = g.color;
          pill.textContent = g.name;
          tagsEl.appendChild(pill);
        }
      });
      cardEl.appendChild(tagsEl);

      cardEl.addEventListener('click', () => {
        if (activeGroup.cards.has(c.name)) {
          activeGroup.cards.delete(c.name);
        } else {
          activeGroup.cards.add(c.name);
        }
        renderProbModal();
      });

      deckPicker.appendChild(cardEl);
    });
  }

  calculateAndRenderProbabilities();
}

function calculateAndRenderProbabilities() {
  const deckCardNames = getAllDeckCardNames();
  const totalDeckSize = deckCardNames.length;
  const handSize = probState.turnHandSize;

  const conditionsList = document.getElementById('prob-conditions-list');
  conditionsList.innerHTML = '';

  if (totalDeckSize < handSize || totalDeckSize === 0) {
    conditionsList.innerHTML = '<div style="color:#64748b;font-size:0.8rem;text-align:center;padding:30px;">メインデッキ枚数が不足しています。</div>';
    return;
  }

  const TRIALS = 100000;
  const successCounts = new Array(probState.conditions.length).fill(0);

  const groupCardSets = {};
  probState.groups.forEach(g => {
    groupCardSets[g.id] = g.cards;
  });

  const indices = new Array(totalDeckSize);
  for (let i = 0; i < totalDeckSize; i++) indices[i] = i;

  for (let t = 0; t < TRIALS; t++) {
    for (let i = 0; i < handSize; i++) {
      const r = i + Math.floor(Math.random() * (totalDeckSize - i));
      const temp = indices[i];
      indices[i] = indices[r];
      indices[r] = temp;
    }

    const handCountsByGroup = {};
    probState.groups.forEach(g => { handCountsByGroup[g.id] = 0; });

    for (let i = 0; i < handSize; i++) {
      const cardName = deckCardNames[indices[i]];
      probState.groups.forEach(g => {
        if (groupCardSets[g.id].has(cardName)) {
          handCountsByGroup[g.id]++;
        }
      });
    }

    const singleResults = {};
    probState.conditions.forEach(c => {
      if (c.type === 'a') {
        singleResults[c.id] = (handCountsByGroup[c.targetGroup] || 0) >= 1;
      } else if (c.type === 'b') {
        singleResults[c.id] = (handCountsByGroup[c.targetGroup] || 0) === 0;
      }
    });

    probState.conditions.forEach((c, idx) => {
      if (c.type === 'a' || c.type === 'b') {
        if (singleResults[c.id]) successCounts[idx]++;
      } else if (c.type === 'c') {
        const subIds = (c.selectedConditions || []).filter(id => id !== c.id);
        if (subIds.length > 0) {
          const allPassed = subIds.every(id => singleResults[id] === true);
          if (allPassed) successCounts[idx]++;
        }
      }
    });
  }

  probState.conditions.forEach((cond, idx) => {
    const success = successCounts[idx];
    const probability = (success / TRIALS) * 100;
    const ratioStr = probability > 0 ? `(約 ${(100 / probability).toFixed(1)} 回に1回)` : '';

    const condCard = document.createElement('div');
    condCard.className = 'prob-cond-card';

    const headerRow = document.createElement('div');
    headerRow.className = 'prob-cond-header';
    headerRow.innerHTML = `
      <span class="prob-cond-title">${cond.label}</span>
      <div class="prob-cond-result-box">
        <span class="prob-percent">${probability.toFixed(1)}%</span>
        <span class="prob-ratio">${ratioStr}</span>
        <button class="btn-xs" style="margin-left:8px;color:#f87171;" data-del-id="${cond.id}">&times;</button>
      </div>
    `;
    condCard.appendChild(headerRow);

    const configRow = document.createElement('div');
    configRow.className = 'prob-cond-config-row';

    let configHtml = `
      <select class="prob-select-sm" data-type-id="${cond.id}">
        <option value="a" ${cond.type === 'a' ? 'selected' : ''}>a. カード群を最低1枚引く (>= 1)</option>
        <option value="b" ${cond.type === 'b' ? 'selected' : ''}>b. カード群を1枚も引かない (== 0)</option>
        <option value="c" ${cond.type === 'c' ? 'selected' : ''}>c. 複合条件 (複数条件の同時達成)</option>
      </select>
    `;

    if (cond.type === 'a' || cond.type === 'b') {
      configHtml += `
        <select class="prob-select-sm" data-target-id="${cond.id}">
          ${probState.groups.map(g => `<option value="${g.id}" ${cond.targetGroup === g.id ? 'selected' : ''}>${g.name}</option>`).join('')}
        </select>
      `;
    } else if (cond.type === 'c') {
      const otherConds = probState.conditions.filter(c => c.id !== cond.id && c.type !== 'c');
      configHtml += `<div class="prob-compound-checks">`;
      if (otherConds.length === 0) {
        configHtml += `<span style="color:#64748b;">他に有効な条件がありません</span>`;
      } else {
        otherConds.forEach(oc => {
          const isChecked = (cond.selectedConditions || []).includes(oc.id);
          configHtml += `
            <label>
              <input type="checkbox" data-compound-parent="${cond.id}" data-compound-target="${oc.id}" ${isChecked ? 'checked' : ''}>
              ${oc.label}
            </label>
          `;
        });
      }
      configHtml += `</div>`;
    }

    configRow.innerHTML = configHtml;
    condCard.appendChild(configRow);

    configRow.querySelector(`[data-type-id="${cond.id}"]`)?.addEventListener('change', (e) => {
      cond.type = e.target.value;
      if (cond.type === 'a' || cond.type === 'b') cond.targetGroup = probState.groups[0]?.id || 'g1';
      if (cond.type === 'c') cond.selectedConditions = [];
      renderProbModal();
    });

    configRow.querySelector(`[data-target-id="${cond.id}"]`)?.addEventListener('change', (e) => {
      cond.targetGroup = e.target.value;
      renderProbModal();
    });

    configRow.querySelectorAll(`[data-compound-parent="${cond.id}"]`).forEach(chk => {
      chk.addEventListener('change', () => {
        const targetId = chk.getAttribute('data-compound-target');
        if (!cond.selectedConditions) cond.selectedConditions = [];
        if (chk.checked) {
          if (!cond.selectedConditions.includes(targetId)) cond.selectedConditions.push(targetId);
        } else {
          cond.selectedConditions = cond.selectedConditions.filter(id => id !== targetId);
        }
        renderProbModal();
      });
    });

    headerRow.querySelector(`[data-del-id="${cond.id}"]`)?.addEventListener('click', () => {
      probState.conditions = probState.conditions.filter(c => c.id !== cond.id);
      renderProbModal();
    });

    conditionsList.appendChild(condCard);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const btnCreateProxy = document.getElementById('btn-create-proxy');
  const btnCreateToken = document.getElementById('btn-create-token');
  const proxyNameInput = document.getElementById('proxy-name');
  const proxyTypeSelect = document.getElementById('proxy-type');

  document.getElementById('btn-undo').addEventListener('click', executeUndo);
  document.getElementById('btn-redo').addEventListener('click', executeRedo);

  document.getElementById('btn-replay-first').addEventListener('click', resetBoardToStepZero);
  document.getElementById('btn-replay-prev').addEventListener('click', () => stepBackward());
  document.getElementById('btn-replay-toggle').addEventListener('click', toggleAutoReplay);
  document.getElementById('btn-replay-next').addEventListener('click', () => stepForward());
  document.getElementById('btn-replay-last').addEventListener('click', () => {
    stopReplay();
    while (replayState.currentIndex < historyRecords.length - 1) {
      replayState.currentIndex++;
      const rec = historyRecords[replayState.currentIndex];
      if (rec.type === 'restriction') {
        setRestrictionState(rec.restrictionKey, rec.active, false);
      } else {
        const card = document.getElementById(rec.cardId);
        const toContainer = document.getElementById(rec.toZoneId);
        if (card && toContainer) {
          if (rec.isFaceDownAfter) card.classList.add('face-down');
          else card.classList.remove('face-down');
          toContainer.appendChild(card);
        }
      }
    }
    updateFieldAndPoolLayout();
    updateCountersAndLogView();
  });

  document.getElementById('btn-export-json').addEventListener('click', exportDeckAndLogJson);
  const jsonFileInput = document.getElementById('json-file-input');
  document.getElementById('btn-trigger-import-json').addEventListener('click', () => jsonFileInput.click());
  jsonFileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      importDeckAndLogJson(e.target.files[0]);
      e.target.value = '';
    }
  });

  const chkDroll = document.getElementById('chk-droll');
  chkDroll.addEventListener('change', () => {
    recordRestrictionToggle('droll', chkDroll.checked);
  });

  const chkAttractor = document.getElementById('chk-attractor');
  chkAttractor.addEventListener('change', () => {
    recordRestrictionToggle('attractor', chkAttractor.checked);
  });

  document.getElementById('btn-quick-save').addEventListener('click', executeQuickSave);
  document.getElementById('btn-quick-load').addEventListener('click', executeQuickLoad);
  document.getElementById('btn-draw-5').addEventListener('click', executeGameStartDraw5);
  document.getElementById('btn-reset-all').addEventListener('click', () => {
    executeResetAll();
    resetLogsAndCounters();
    setRestrictionState('droll', false, false);
    setRestrictionState('attractor', false, false);
  });

  document.getElementById('btn-clear-log').addEventListener('click', resetLogsAndCounters);
  document.getElementById('btn-copy-log').addEventListener('click', () => {
    if (historyRecords.length === 0) {
      alert('コピーするログがありません。');
      return;
    }
    const logTexts = historyRecords.map(r => {
      if (r.type === 'restriction') {
        return `[${r.step}] ⚠ 効果: ${r.title} [${r.active ? 'ON' : 'OFF'}]`;
      }
      return `[${r.step}] ${r.fromName} ➔ ${r.toName}: ${r.cardName}`;
    });
    navigator.clipboard.writeText(logTexts.join('\n')).then(() => {
      alert('展開ログをクリップボードにコピーしました！');
    });
  });

  document.getElementById('btn-start-replace').addEventListener('click', startReplaceMode);
  document.getElementById('btn-cancel-replace').addEventListener('click', cancelReplaceMode);
  document.getElementById('btn-execute-replace').addEventListener('click', executeInlineReplace);

  // 確率シミュレーターモーダル制御
  const probModal = document.getElementById('prob-modal');
  document.getElementById('btn-open-prob-modal').addEventListener('click', () => {
    probModal.style.display = 'flex';
    renderProbModal();
  });
  document.getElementById('btn-close-prob-modal').addEventListener('click', () => {
    probModal.style.display = 'none';
  });

  // ヘルプモーダル制御
  const helpModal = document.getElementById('help-modal');
  document.getElementById('btn-open-help-modal').addEventListener('click', () => {
    helpModal.style.display = 'flex';
  });
  document.getElementById('btn-close-help-modal').addEventListener('click', () => {
    helpModal.style.display = 'none';
  });

  document.getElementById('radio-turn-first').addEventListener('change', () => {
    probState.turnHandSize = 5;
    renderProbModal();
  });
  document.getElementById('radio-turn-second').addEventListener('change', () => {
    probState.turnHandSize = 6;
    renderProbModal();
  });

  document.getElementById('btn-add-prob-group').addEventListener('click', () => {
    const nextIdx = probState.groups.length + 1;
    const colors = ['#ec4899', '#8b5cf6', '#10b981', '#f97316', '#06b6d4', '#14b8a6', '#f43f5e'];
    const color = colors[(nextIdx - 1) % colors.length];
    const newGroup = {
      id: `g${Date.now()}`,
      name: `カード群${nextIdx}`,
      color: color,
      cards: new Set()
    };
    probState.groups.push(newGroup);
    probState.activeGroupId = newGroup.id;
    renderProbModal();
  });

  document.getElementById('btn-delete-active-group').addEventListener('click', () => {
    if (probState.groups.length <= 1) {
      alert('これ以上カード群を削除することはできません。');
      return;
    }
    const delId = probState.activeGroupId;
    probState.groups = probState.groups.filter(g => g.id !== delId);
    probState.activeGroupId = probState.groups[0].id;

    probState.conditions.forEach(cond => {
      if (cond.targetGroup === delId) cond.targetGroup = probState.groups[0].id;
    });

    renderProbModal();
  });

  document.getElementById('btn-add-prob-condition').addEventListener('click', () => {
    const nextIdx = probState.conditions.length + 1;
    probState.conditions.push({
      id: `c${Date.now()}`,
      label: `条件${nextIdx}`,
      type: 'a',
      targetGroup: probState.groups[0]?.id || 'g1'
    });
    renderProbModal();
  });

  setupDropTargets();

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      if (e.shiftKey) executeRedo();
      else executeUndo();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      executeRedo();
    }
  });

  btnCreateProxy.addEventListener('click', () => {
    const name = proxyNameInput.value.trim();
    if (!name) {
      alert('カード名を入力してください。');
      return;
    }

    const typeClass = `card-type-${proxyTypeSelect.value}`;
    const targetZoneId = 'candidate-pool';
    const targetPool = document.getElementById(targetZoneId);
    const cardId = `proxy-${cardIdCounter++}`;

    const cardObj = {
      id: cardId,
      name: name,
      typeClass: typeClass,
      initialZone: targetZoneId,
      initialIndex: currentDeckCardsMaster.length + 1
    };

    currentDeckCardsMaster.push(cardObj);
    const card = createCardElement(cardObj);
    targetPool.appendChild(card);
    proxyNameInput.value = '';
    updateFieldAndPoolLayout();
  });

  btnCreateToken.addEventListener('click', () => {
    const targetZoneId = 'free-slot';
    const targetPool = document.getElementById(targetZoneId);
    const cardId = `token-${cardIdCounter++}`;

    const cardObj = {
      id: cardId,
      name: 'トークン',
      typeClass: 'card-type-token',
      initialZone: targetZoneId,
      initialIndex: currentDeckCardsMaster.length + 1
    };

    currentDeckCardsMaster.push(cardObj);
    const card = createCardElement(cardObj);
    targetPool.appendChild(card);
    updateFieldAndPoolLayout();
    showToast('トークンをフリー枠に生成しました');
  });

  checkUrlHashImport();
  window.addEventListener('hashchange', checkUrlHashImport);
});