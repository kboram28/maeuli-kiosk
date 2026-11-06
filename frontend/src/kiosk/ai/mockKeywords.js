// AI 키워드 규칙을 흉내 낸 임시 데이터. 응답 모양은 postKeywords 와 같다.

const NUM = { 한: '1', 두: '2', 세: '3', 네: '4', 다섯: '5' };

const DOMAIN_VALUE = {
  공지: 'NOTICE',
  장터: 'MARKET',
  장바구니: 'MARKET',
  공동구매: 'MARKET',
  품앗이: 'PUMASI',
  일손: 'PUMASI',
};

const NOTICE_VALUE = {
  이장님: 'VILLAGE_HEAD',
  면사무소: 'LOCAL_GOV',
  복지: 'WELFARE',
  '버스 시간': 'BUS',
};

const INTENT_BY_DOMAIN = {
  NOTICE: 'NOTICE_BROWSE',
  MARKET: 'MARKET_PURCHASE',
  PUMASI: 'PUMASI_LIST',
};

const FINDERS = [
  // 왜: 「11월 7일」이 「7일」로만 잡혔다(11/03 로컬 시험). 같은 자리에서 시작하는 긴 말이 남으므로 앞에 둔다
  { type: 'date_range', re: /\d{1,2}월\s*\d{1,2}일|이번 주|내일|\d{1,2}일|[월화수목금토일]요일/g },
  { type: 'time', re: /하루 종일|오전|오후/g },
  { type: 'place', re: /마을회관|감자밭/g },
  { type: 'notice_category', re: /버스 시간|이장님|면사무소|복지/g },
  { type: 'domain', re: /공동구매|장바구니|장터|품앗이|일손|공지/g },
  { type: 'entity', re: /배추|계란|라면|휴지/g },
  // 왜: 「하나」는 단위가 없어 AI 도 수량으로 보지 않는다. 한·두·세·네·다섯 과 숫자만 잡는다
  { type: 'quantity', re: /(한|두|세|네|다섯|\d+)\s*(포기|판|봉지|명)/g },
  // 왜: 취소 후보 팝업에서 「2번」이라고 말해도 칩이 없어 무엇으로 들렸는지 볼 수 없었다(11/03 로컬 시험)
  // 왜 (?![지호]): 「2번지」(주소)·「2번호」 같은 말은 번호 고르기가 아니다
  { type: 'choice', re: /\d{1,2}\s*번째|\d{1,2}\s*번(?![지호])|(?:첫|두|세|네|다섯)\s*번째/g },
];

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const CHOICE_NUM = { 첫: '1', 두: '2', 세: '3', 네: '4', 다섯: '5' };

function valueOf(type, word, match) {
  if (type === 'domain') return DOMAIN_VALUE[word] || null;
  if (type === 'notice_category') return NOTICE_VALUE[word] || null;
  if (type === 'choice') {
    // 왜: 「2번」·「두 번째」는 고른 번호만 값으로 남긴다
    const digits = String(word).match(/\d{1,2}/);
    if (digits) return digits[0];
    const spoken = String(word).match(/첫|두|세|네|다섯/);
    return spoken ? CHOICE_NUM[spoken[0]] : null;
  }
  if (type === 'quantity') {
    const amount = NUM[match[1]] || match[1];
    return `${amount}${match[2]}`;
  }
  return null;
}

function collect(text) {
  const found = [];
  FINDERS.forEach((finder) => {
    const re = new RegExp(finder.re.source, 'g');
    let match = re.exec(text);
    while (match) {
      const word = match[0];
      found.push({
        word,
        type: finder.type,
        value: valueOf(finder.type, word, match),
        start: match.index,
        end: match.index + word.length,
      });
      match = re.exec(text);
    }
  });
  // 왜: 같은 자리에서 시작하면 긴 말 하나만 남긴다. 「버스 시간」이 짧은 말과 겹치지 않게 한다
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  found.forEach((item) => {
    const overlaps = kept.some((prev) => item.start < prev.end && item.end > prev.start);
    if (!overlaps) kept.push(item);
  });
  return kept;
}

/** 키워드를 칩으로 바꾼다. 들은 말 그대로면 heard, 숫자·단위를 바꾸거나 화면 상품으로 짐작하면 guessed. */
function chipsOf(keywords) {
  const skip = new Set();
  const chips = [];
  const cabbage = keywords.find((item) => item.word === '배추');
  const qty = keywords.find((item) => item.type === 'quantity');
  if (cabbage && qty?.value) {
    // 왜: 「배추 한 포기」를 「배추 1포기」로 고쳐 읽은 것은 짐작한 말이다
    chips.push({ text: `배추 ${qty.value}`, source: 'guessed', type: 'entity' });
    skip.add(cabbage);
    skip.add(qty);
  }
  keywords.forEach((item) => {
    if (skip.has(item) || item.word === '취소') return;
    if (item.word === '계란') {
      // 왜: 화면에 「계란 15구」가 있으면 들은 「계란」을 그 상품으로 짐작한다
      chips.push({ text: '계란 15구', source: 'guessed', type: item.type });
      return;
    }
    if (item.type === 'quantity' && item.value && item.value !== item.word) {
      chips.push({ text: item.value, source: 'guessed', type: item.type });
      return;
    }
    chips.push({ text: item.word, source: 'heard', type: item.type });
  });
  return chips;
}

const WEEKDAY_NAMES = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function pad2(value) {
  return String(value).padStart(2, '0');
}

function seoulToday(now) {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day, iso };
}

function seoulDate(year, month, day) {
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  const date = new Date(`${iso}T12:00:00+09:00`);
  if (Number.isNaN(date.getTime())) return null;
  const back = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  if (back !== iso) return null;
  const label = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'short' }).format(date);
  const index = WEEKDAY_INDEX[label];
  if (index === undefined) return null;
  return { iso, weekday: WEEKDAY_NAMES[index] };
}

/**
 * 날짜와 요일이 같이 있고 서로 다를 때만 확인 질문을 만든다.
 * 없으면 null. 오늘(now)은 시험할 때 고정한다. 한국 시간 기준.
 */
function dateConfirmOf(spoken, now) {
  // 왜: 서버 키워드에 아직 없는 값이라 Front 에서 먼저 흐름을 시험한다. 서버 값이 오면 VITE_KEYWORD_SOURCE=api 로 바꾼다
  const monthDay = spoken.match(/(\d{1,2})월\s*(\d{1,2})일/);
  const dayOnly = monthDay ? null : spoken.match(/(\d{1,2})일/);
  const dateWord = monthDay || dayOnly;
  const weekWord = spoken.match(/[월화수목금토일]요일/);
  if (!dateWord || !weekWord) return null;
  const today = seoulToday(now);
  let year = today.year;
  let month = monthDay ? Number(monthDay[1]) : today.month;
  const day = Number(monthDay ? monthDay[2] : dayOnly[1]);
  if (!monthDay && day < today.day) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  let resolved = seoulDate(year, month, day);
  if (resolved && resolved.iso < today.iso) resolved = seoulDate(year + 1, month, day);
  if (!resolved || resolved.weekday === weekWord[0]) return null;
  const start = Math.min(dateWord.index, weekWord.index);
  const end = Math.max(dateWord.index + dateWord[0].length, weekWord.index + weekWord[0].length);
  return {
    confirm_text: `${day}일은 ${resolved.weekday}이에요. 맞나요?`,
    date_check: {
      date: resolved.iso,
      said_weekday: weekWord[0],
      weekday: resolved.weekday,
      text: spoken.slice(start, end),
    },
  };
}

/** 문장에서 임시 키워드를 만든다. 250ms 뒤에 돌려준다. */
export async function mockKeywords(text, { signal, now = new Date() } = {}) {
  // 왜: 실제 왕복처럼 잠깐 기다린 뒤 확인창이 「알아듣는 중」을 거치게 한다
  await wait(250, signal);
  const spoken = String(text || '');
  const keywords = collect(spoken);
  const dateConfirm = dateConfirmOf(spoken, now);
  return {
    text: spoken,
    intent: intentOf(spoken, keywords),
    keywords,
    chips: chipsOf(keywords),
    ...(dateConfirm || {}),
  };
}

function intentOf(spoken, keywords) {
  const domain = keywords.find((item) => item.type === 'domain');
  if (!domain) return null;
  // 왜: 공지를 언제까지·어디서·신청 방법으로 물으면 목록이 아니라 그 공지 질문이다
  if (domain.value === 'NOTICE' && /언제까지|어디서|신청 방법/.test(spoken)) return 'NOTICE_QUESTION';
  // 왜: 품앗이 결과나 보고는 목록이 아니라 결과 보고다
  if (domain.value === 'PUMASI' && /결과|보고/.test(spoken)) return 'PUMASI_RESULT_REPORT';
  return INTENT_BY_DOMAIN[domain.value] || null;
}
