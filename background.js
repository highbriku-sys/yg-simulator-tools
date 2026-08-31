chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id && tab.url && tab.url.includes('db.yugioh-card.com')) {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractDeckFromExternalDb
    });

    if (results && results[0] && results[0].result) {
      const payload = results[0].result;
      const targetUrl = chrome.runtime.getURL('index.html') + '#deck=' + encodeURIComponent(JSON.stringify(payload));
      chrome.tabs.create({ url: targetUrl });
      return;
    }
  }

  const targetUrl = chrome.runtime.getURL('index.html');
  chrome.tabs.create({ url: targetUrl });
});

function extractDeckFromExternalDb() {
  function getCards(sec) {
    if (!sec) return [];
    const cards = [];
    const imgs = sec.querySelectorAll('img');
    imgs.forEach(img => {
      let src = img.getAttribute('src') || '';
      let name = (img.getAttribute('alt') || img.getAttribute('title') || '').trim();
      if (src.includes('get_image') || src.includes('c_images') || src.includes('download_image')) {
        if (!src.startsWith('http')) src = 'https://www.db.yugioh-card.com' + src;
        cards.push({ name: name || 'カード', src: src });
      }
    });

    if (cards.length === 0) {
      const rows = sec.querySelectorAll('.t_row');
      rows.forEach(r => {
        const nameEl = r.querySelector('.card_name,.name,.cn');
        const numEl = r.querySelector('.num,input[name*="num"]');
        const copies = numEl ? parseInt(numEl.value || numEl.textContent || '1', 10) : 1;
        const name = (nameEl ? nameEl.textContent : '').trim();
        const img = r.querySelector('img');
        let src = img ? img.getAttribute('src') : '';
        if (src && !src.startsWith('http')) src = 'https://www.db.yugioh-card.com' + src;
        if (name) {
          for (let i = 0; i < copies; i++) {
            cards.push({ name: name, src: src });
          }
        }
      });
    }
    return cards;
  }

  const mainBox = document.querySelector('#main,.main_deck') || document;
  const extraBox = document.querySelector('#extra,.extra_deck');
  const sideBox = document.querySelector('#side,.side_deck');

  let main = getCards(mainBox);
  let extra = getCards(extraBox);
  let side = getCards(sideBox);

  if (main.length === 0 && extra.length === 0) {
    const allImgs = Array.from(document.querySelectorAll('img')).filter(img => (img.src || '').includes('get_image'));
    allImgs.forEach((img, idx) => {
      let src = img.src;
      let name = img.alt || `Card ${idx + 1}`;
      if (idx < 45) main.push({ name, src });
      else if (idx < 60) extra.push({ name, src });
      else side.push({ name, src });
    });
  }

  if (main.length === 0 && extra.length === 0) {
    alert('デッキ情報が見つかりませんでした。デッキ詳細画面で実行してください。');
    return null;
  }

  return { main, extra, side };
}