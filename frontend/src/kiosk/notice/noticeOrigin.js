// 공지를 누가 올렸는지 판정한다. 주제 분류(category)와 헷갈리지 말 것.
// LOCAL 은 「지역별 소식」일 뿐, 이장님이 올렸다는 뜻이 아니다.
export const isVillageNotice = (notice) => notice?.origin?.code === 'VILLAGE_HEAD';
// origin 이 아직 없는 서버·옛 목업이면 false → 「지자체 공지」로 보인다.
