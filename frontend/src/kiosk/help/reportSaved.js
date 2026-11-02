// 품앗이 결과 알리기 — 저장됐는지 상세 응답만으로 본다. 화면과 시험이 같이 쓴다.

export function readApplicants(source) {
  const list = source?.applicants || source?.applications || [];
  return list
    .map((item) => ({
      applicationId: item.application_id,
      name: item.display_name || item.member_name || item.name || '이름 없음',
      // 왜: 실서버는 참석 여부를 applicants[].status.code(ATTENDED/NO_SHOW)로 준다. 목 서버는 attended boolean
      attended: typeof item.attended === 'boolean'
        ? item.attended
        : (item.status?.code === 'ATTENDED'
          ? true
          : (item.status?.code === 'NO_SHOW' ? false : null)),
    }))
    .filter((item) => item.applicationId);
}

// 이미 처리됐다는 답을 받았을 때. 모집이 완료이고, 서버가 참석 여부를 주면 보낸 값과 같아야 저장된 것으로 본다.
// 왜: 실서버 상세는 { request, applicants } — 상태는 request.status
export function sameReportSaved(detail, results) {
  const statusCode = detail?.request?.status?.code ?? detail?.status?.code;
  if (statusCode !== 'COMPLETED') return false;
  const known = new Map(readApplicants(detail)
    .filter((item) => item.attended !== null)
    .map((item) => [item.applicationId, item.attended]));
  return results.every((row) => !known.has(row.application_id) || known.get(row.application_id) === row.attended);
}
