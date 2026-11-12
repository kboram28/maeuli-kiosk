// 복지 상세(W-02) 「신청」·「대상」 줄 글 다듬기 — PM 확정 2026-11-12 「W-02 온라인 신청 표기」.
// 왜: 서버 원문(복지 공공 API)은 「○」·「-」 머리표, 빈 줄, 긴 링크(https://www.gov.kr/portal/...)가 그대로 와서
//     어르신이 읽기 어렵고 2쪽 넘게 밀렸다. 글 내용은 바꾸지 않고 모양만 정리한다.
// 규칙(PM 확정):
//   · 온라인 신청은 「사이트 이름 (짧은 공식 주소)」 — 예: 정부24 (www.gov.kr)
//   · 온라인 신청과 방문 신청은 각각 한 항목(한 줄 묶음)으로 나눈다
//   · 사이트 이름을 모르는 주소는 이름을 지어내지 않고 짧은 주소만 보인다

// 왜(11/12 화면 확인): 「정부24 (www.gov.kr)」 사이가 일반 빈칸이면 줄 끝에서 「(www.gov.kr)」만 다음 줄로 떨어진다.
//   이름과 주소는 한 덩어리로 읽어야 하므로 줄이 안 나뉘는 빈칸(NBSP)으로 잇는다. 테스트·글 비교는 일반 빈칸으로 본다.
const NBSP = '\u00A0';

// 확인된 공식 사이트만 이름을 붙인다. 새 사이트는 PM·Data 확인 뒤에만 더한다.
const KNOWN_SITES = {
  'gov.kr': { name: '정부24', short: 'www.gov.kr' },
  'bokjiro.go.kr': { name: '복지로', short: 'www.bokjiro.go.kr' },
};

// 「온라인 신청」·「방문 신청」처럼 줄 앞에 오는 신청 종류. 띄어쓰기 없는 원문(방문신청)도 같은 이름으로 맞춘다.
const KIND_NAMES = [
  { pattern: /^(온라인|인터넷)\s*신청$/, name: '온라인 신청' },
  { pattern: /^방문\s*신청$/, name: '방문 신청' },
];

// 줄 앞 머리표(○ ● • - * ·)와 앞뒤 빈칸을 뗀다
function stripBullet(line) {
  return line.replace(/^[\s○●◦•·\-*]+/, '').trim();
}

// 주소의 호스트(www. 뗀 것)로 확인된 사이트를 찾는다
function knownSite(host) {
  const bare = host.toLowerCase().replace(/^www\./, '');
  return KNOWN_SITES[bare] || null;
}

// 긴 링크 → 「사이트 이름 (짧은 주소)」. 모르는 사이트면 짧은 주소만.
// http(s):// 가 있는 주소와 www. 로 시작하는 주소 둘 다 바꾼다.
function shortenUrls(text) {
  return text.replace(/(?:https?:\/\/|(?=www\.))([A-Za-z0-9.-]+\.[A-Za-z]{2,})[^\s)]*/g, (match, host) => {
    const site = knownSite(host);
    if (site) return `${site.name}${NBSP}(${site.short})`;
    return host.toLowerCase();
  });
}

// 「정부24」라고만 적힌 줄에도 공식 주소를 붙인다(가족이 휴대폰에서 대조할 수 있게).
// 이미 괄호가 붙어 있으면(예: 정부24(공인인증서 신청) · 정부24 (www.gov.kr)) 건드리지 않는다.
function addKnownAddress(text) {
  return text.replace(/정부24(?!\s*\()/g, `정부24${NBSP}(www.gov.kr)`);
}

// 원문 줄 앞의 「신청처 분류 :」 머리말. 줄 이름(신청)·종류(방문 신청)와 겹쳐서 쌍점만 두 번 보였다.
// 왜(11/12 동동): 「방문 신청 - 주민센터 : 해당 과 및 …」처럼 쌍점이 남는 사업도
//   출산장려금처럼 「방문 신청 - 해당 과 및 …」로 보이게 한다. 내용 글은 그대로 둔다.
// 목록에 있는 말만 뗀다 — 「단순 구입 사업: …」처럼 뜻이 있는 머리말은 남긴다.
const HEAD_WORDS = /^(주민센터|행정복지센터|읍면사무소|보건소|기타|신청\s*방법|접수\s*방법)\s*[:：]\s*/;

// 앞말 떼기: ① 목록에 있는 머리말 ② 「주민센터 : 거주지 관할 읍면동 주민센터에 …」처럼 앞말이 뒷말에 다시 나오는 경우
function dropRepeatedHead(text) {
  if (HEAD_WORDS.test(text)) return text.replace(HEAD_WORDS, '').trim();
  const match = text.match(/^([^:：]{1,10})\s*[:：]\s*(.+)$/);
  if (match && match[2].includes(match[1].trim())) return match[2].trim();
  return text;
}

// 남은 「이름 : 내용」(지급방법 : … · 주소 : … · 문의처 : …)은 이름이 뜻을 가져서 지우지 않고,
// 화면의 「방문 신청 - …」과 같은 「 - 」로 바꾼다. 왜(11/12 동동): 한 화면에 쌍점과 줄표가 섞여 보이지 않게.
// 시간(09:00)처럼 숫자 사이 쌍점은 그대로 둔다. 「접 수 처」처럼 띄어 쓴 이름은 붙인다. 겹친 빈칸은 하나로.
function colonToDash(text) {
  return text
    .replace(/(접|문)\s(수|의)\s처/g, '$1$2처')
    .replace(/([^\d\s])\s*[:：]\s*/g, '$1 - ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

// 한 줄에 몰려 온 원문(「… 지원    - 저축기간 : 36개월 ○ 접수처 : …」 · 「1) … 2) …」)을 줄로 나눈다.
// 왜(11/12): 머리표가 줄 중간에 있으면 줄 나눔·머리표 떼기가 안 돼 한 덩어리 긴 글로 보였다.
// 줄 중간의 「○」, 빈칸 두 칸 이상 뒤 「- 」, 빈칸 뒤 「2)」 같은 번호 앞에서만 나눈다.
function splitRunOn(text) {
  return text
    .replace(/[^\S\n]+(?=○)/g, '\n')
    .replace(/[^\S\n]{2,}(?=-\s)/g, '\n')
    .replace(/[^\S\n]+(?=\d\)\s)/g, '\n');
}

// 줄이 신청 종류 머리줄이면 그 이름, 아니면 null
function kindOf(line) {
  const found = KIND_NAMES.find((kind) => kind.pattern.test(line));
  return found ? found.name : null;
}

// 「온라인 신청 : 정부24」·「방문 신청 - 주민센터」처럼 한 줄에 종류와 내용이 같이 있으면 나눈다
function splitInlineKind(line) {
  const match = line.match(/^((?:온라인|인터넷|방문)\s*신청)\s*[:：\-]\s*(.+)$/);
  if (!match) return null;
  return { kind: kindOf(match[1]), body: match[2].trim() };
}

/**
 * 「신청」 줄 원문 → 화면 글.
 * 결과는 줄바꿈(\n)으로 나눈 항목들. 각 항목은 「종류 - 내용」으로 시작한다. 화면은 white-space: pre-line 이라 줄마다 보인다.
 * 예) '○ 온라인 신청 \r\n - https://www.gov.kr/portal/onestopSvc/happyBirth\r\n\r\n○ 방문 신청\r\n - 주민센터 : 거주지 관할 읍면동 주민센터에 방문 신청'
 *   → '온라인 신청 - 정부24 (www.gov.kr)\n방문 신청 - 거주지 관할 읍면동 주민센터에 방문 신청'
 * 빈 값(null·''·not_stated)은 그대로 돌려준다 → 「안내 없음」은 guideText 가 정한다.
 */
export function applyMethodText(raw) {
  if (!raw || raw === 'not_stated') return raw;
  const lines = splitRunOn(String(raw).replace(/\r/g, ''))
    .split('\n')
    .map(stripBullet)
    .filter(Boolean);

  // items: [{ kind: '온라인 신청' | '방문 신청' | null, parts: [내용 줄들] }]
  const items = [];
  lines.forEach((line) => {
    const kind = kindOf(line);
    if (kind) {
      // 머리줄만 있는 줄 → 새 항목을 연다. 내용은 다음 줄들에서 붙인다.
      items.push({ kind, parts: [] });
      return;
    }
    const inline = splitInlineKind(line);
    if (inline) {
      items.push({ kind: inline.kind, parts: [inline.body] });
      return;
    }
    const last = items[items.length - 1];
    if (last && last.kind) {
      last.parts.push(line); // 머리줄 아래 내용 줄 → 그 항목에 붙인다
    } else {
      items.push({ kind: null, parts: [line] }); // 종류 없는 줄은 그 줄 하나가 한 항목
    }
  });

  return items
    .map(({ kind, parts }) => {
      const body = parts
        .map((part) => addKnownAddress(colonToDash(shortenUrls(dropRepeatedHead(part))))) // 순서: 머리말 떼기 → 링크 줄이기 → 쌍점 → 정부24 주소
        .join('\n'); // 원문 줄 나눔은 살린다(한 항목 안 여러 줄)
      if (!kind) return body;
      // 왜: 원문 안에도 「주민센터 : …」처럼 쌍점이 있어 종류 뒤는 「 - 」로 나눈다(Figma S-31p2 표기와 같음)
      return body ? `${kind} - ${body}` : kind;
    })
    .join('\n');
}

/**
 * 「대상」 줄 원문 → 화면 글. 「○ 지원대상 :」 같은 머리말을 뗀다(줄 이름이 이미 「대상」).
 * 예) '○ 지원대상 : 신생아의 출생일 ...' → '신생아의 출생일 ...'
 */
export function targetText(raw) {
  if (!raw || raw === 'not_stated') return raw;
  return String(raw)
    .replace(/\r/g, '')
    .split('\n')
    .map(stripBullet)
    .filter(Boolean)
    .map((line) => line.replace(/^지원\s*대상\s*[:：]\s*/, ''))
    .join('\n');
}
