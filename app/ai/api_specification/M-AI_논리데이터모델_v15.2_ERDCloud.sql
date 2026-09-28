-- M-AI 마을이 논리 데이터 모델 v15 (2026-09-24) — ERDCloud 가져오기용 DDL (MySQL 문법)
-- 기준: 데이터 사전 v15.2 · API 명세서 v15.2 · 테이블 49개 · 컬럼 430개 · 외래키 94개 · 유일 제약 3개
-- v15 변경: market_request.request_key 삭제, kiosk_session.last_activity_at 추가, market_cart.submitted_request_id 유일 제약 추가, market_cart(member_id, visit_id) 유일 제약 삭제(제출 뒤 새 장바구니), 결정 사항에 맞춰 컬럼 설명 갱신
-- v15.2 변경(2026-09-27): 구조 변경 없음. market_cart.visit_id 설명 정리. 제출 전 장바구니 유일 규칙은 물리 설계(PostgreSQL)에서
--   CREATE UNIQUE INDEX uq_market_cart_open ON market_cart (member_id, visit_id) WHERE submitted_request_id IS NULL;
-- 타입 메모: 식별자 uuid → CHAR(36), timestamptz → DATETIME, pgvector → BLOB (물리 설계에서 확정)

SET NAMES utf8mb4;

CREATE TABLE `village` (
  `village_id` CHAR(36) NOT NULL COMMENT '마을 식별자',
  `village_name` VARCHAR(60) NOT NULL COMMENT '마을 이름(대기 화면 표시)',
  `sigungu_code` VARCHAR(30) NOT NULL COMMENT '시군 코드',
  `eupmyeon_code` VARCHAR(30) NOT NULL COMMENT '읍면 코드',
  `is_virtual` BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'G3 가상 마을 여부',
  PRIMARY KEY (`village_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='마을';

CREATE TABLE `mart` (
  `mart_id` CHAR(36) NOT NULL COMMENT '마트 식별자',
  `mart_name` VARCHAR(60) NOT NULL COMMENT '마트 이름',
  `contact_phone` VARCHAR(100) NULL COMMENT '연락처',
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE COMMENT '거래 중 여부',
  PRIMARY KEY (`mart_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='마트';

CREATE TABLE `kiosk_device` (
  `device_id` CHAR(36) NOT NULL COMMENT '단말 식별자',
  `village_id` CHAR(36) NOT NULL COMMENT '설치 마을',
  `device_key_hash` VARCHAR(255) NOT NULL COMMENT '단말 키 해시(원본 저장 금지)',
  `device_status` VARCHAR(30) NOT NULL COMMENT '사용·폐기',
  `issued_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '발급 시각',
  `revoked_at` DATETIME NULL COMMENT '폐기 시각',
  PRIMARY KEY (`device_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='키오스크 단말';

CREATE TABLE `admin_account` (
  `account_id` CHAR(36) NOT NULL COMMENT '계정 식별자',
  `login_id` VARCHAR(100) NOT NULL COMMENT '아이디',
  `password_hash` VARCHAR(255) NOT NULL COMMENT '비밀번호 해시',
  `role` VARCHAR(30) NOT NULL COMMENT 'LOCAL_GOV·VILLAGE_HEAD·MART_STAFF',
  `region_code` VARCHAR(30) NULL COMMENT '담당 지역(지자체 담당자)',
  `mart_id` CHAR(36) NULL COMMENT '소속 마트(마트 담당자)',
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE COMMENT '사용 여부',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성 시각',
  PRIMARY KEY (`account_id`),
  UNIQUE KEY `uk_admin_account_login_id` (`login_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='관리자 계정';

CREATE TABLE `account_village` (
  `account_id` CHAR(36) NOT NULL COMMENT '계정',
  `village_id` CHAR(36) NOT NULL COMMENT '담당 마을',
  `granted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '부여 시각',
  PRIMARY KEY (`account_id`, `village_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='계정 담당 마을';

CREATE TABLE `account_permission` (
  `account_id` CHAR(36) NOT NULL COMMENT '운영 계정',
  `permission_code` VARCHAR(30) NOT NULL COMMENT '행위 권한 코드',
  `granted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '부여 시각',
  PRIMARY KEY (`account_id`, `permission_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='계정 행위 권한';

CREATE TABLE `admin_session` (
  `admin_session_id` CHAR(36) NOT NULL COMMENT '토큰 식별자',
  `account_id` CHAR(36) NOT NULL COMMENT '계정',
  `issued_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '발급 시각',
  `expires_at` DATETIME NOT NULL COMMENT '만료 시각',
  `revoked_at` DATETIME NULL COMMENT '회수 시각',
  PRIMARY KEY (`admin_session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='관리자 토큰';

CREATE TABLE `app_config` (
  `config_key` VARCHAR(120) NOT NULL COMMENT '설정 이름(help.apply_deadline_time 등 — 목록은 데이터 사전 「설정값 키」 시트)',
  `config_value` VARCHAR(100) NOT NULL COMMENT '값',
  `description` VARCHAR(100) NULL COMMENT '설명',
  `updated_by_account_id` CHAR(36) NULL COMMENT '바꾼 계정',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '변경 시각',
  PRIMARY KEY (`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='설정값';

CREATE TABLE `member` (
  `member_id` CHAR(36) NOT NULL COMMENT '회원 식별자',
  `village_id` CHAR(36) NOT NULL COMMENT '소속 마을',
  `name` VARCHAR(60) NOT NULL COMMENT '이름',
  `birth_date` DATE NOT NULL COMMENT '생년월일(동명이인 확인·나이 계산 기준)',
  `gender` VARCHAR(30) NULL COMMENT '성별(필요한 사업이 있을 때)',
  `registration_status` VARCHAR(30) NOT NULL COMMENT '등록 상태',
  `pin_hash` VARCHAR(255) NOT NULL COMMENT '비밀번호 4자리 해시',
  `pin_failed_total` INT NOT NULL DEFAULT 0 COMMENT '모든 단말 합계 실패 횟수(성공 시 0). 15회 이상이면 계정 잠금',
  `account_locked_at` DATETIME NULL COMMENT '계정 잠금 시각(모든 단말 합계 15회 이상). 지자체 담당자만 해제',
  -- PM 검토(2026-09-28): name_search_key 는 실제로도 쓰는 코드가 없어 삭제로 확정(운영 DB도 컬럼 제거,
  -- 백엔드 마이그레이션 a1b2c3d4e5f6). "후속 기능" 으로 남겨둘 만큼 구체적 계획이 없어 보류 대신 삭제를 택함.
  `registration_id` CHAR(36) NULL COMMENT '현장 등록 신청에서 이어받은 건',
  `profile_version` INT NOT NULL DEFAULT 1 COMMENT '정보 버전(동시 수정 검사)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '등록 시각',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경 시각',
  PRIMARY KEY (`member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='회원';

CREATE TABLE `member_contact` (
  `member_id` CHAR(36) NOT NULL COMMENT '회원(1:1)',
  `phone` VARCHAR(100) NOT NULL COMMENT '전화번호 원본(지자체 담당자만 조회)',
  `source` VARCHAR(30) NOT NULL COMMENT '정보 출처',
  `last_confirmed_at` DATETIME NULL COMMENT '마지막 확인일',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '변경 시각',
  PRIMARY KEY (`member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='회원 연락처';

CREATE TABLE `member_category_value` (
  `member_id` CHAR(36) NOT NULL COMMENT '회원',
  `category_code` VARCHAR(30) NOT NULL COMMENT '분류(가구·경제·주거·농업·별도 보호 등 11종)',
  `field_code` VARCHAR(30) NOT NULL COMMENT '항목(lives_alone, incomes 등)',
  `value` VARCHAR(100) NULL COMMENT '값(구조가 필요한 항목은 구조값)',
  `value_status` VARCHAR(30) NOT NULL DEFAULT 'KNOWN' COMMENT 'KNOWN·UNKNOWN·NOT_ENTERED·DECLINED·NOT_APPLICABLE',
  `source` VARCHAR(30) NOT NULL COMMENT '기관 자료·주민 진술·담당자 확인',
  `last_confirmed_at` DATETIME NULL COMMENT '마지막 확인일',
  `is_protected` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '별도 보호 정보 여부(동의·권한 필요)',
  PRIMARY KEY (`member_id`, `category_code`, `field_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='회원 정보 값';

CREATE TABLE `member_history` (
  `history_id` CHAR(36) NOT NULL COMMENT '이력 식별자',
  `member_id` CHAR(36) NOT NULL COMMENT '회원',
  `profile_version` INT NOT NULL DEFAULT 1 COMMENT '이 변경으로 생긴 버전',
  `category_code` VARCHAR(30) NULL COMMENT '분류',
  `field_code` VARCHAR(30) NULL COMMENT '바뀐 항목',
  `old_value` VARCHAR(100) NULL COMMENT '이전 값',
  `new_value` VARCHAR(100) NULL COMMENT '새 값',
  `change_type` VARCHAR(30) NOT NULL COMMENT '정보 수정·비밀번호 초기화·잠금 해제',
  `reason` VARCHAR(100) NULL COMMENT '사유',
  `info_change_request_id` CHAR(36) NULL COMMENT '연결된 수정 요청',
  `changed_by_account_id` CHAR(36) NOT NULL COMMENT '바꾼 계정',
  `changed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '변경 시각',
  PRIMARY KEY (`history_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='회원 정보 변경 이력';

CREATE TABLE `member_registration` (
  `registration_id` CHAR(36) NOT NULL COMMENT '신청 식별자',
  `village_id` CHAR(36) NOT NULL COMMENT '신청 마을(단말 키로 결정)',
  `name` VARCHAR(60) NOT NULL COMMENT '이름',
  `birth_date` DATE NOT NULL COMMENT '생년월일',
  -- PM 검토(2026-09-28): 얼굴 인식은 G3에서 안 쓴다(얼굴 등록·확인은 G4 이후). G3 등록은 이름·생년월일만
  -- 받으므로 NOT NULL 이면 G3 등록 자체가 막힌다. NULL 허용으로 바꾸고, 값이 있으면 반드시 생체 정보
  -- consent(purpose='biometric', agreed=true)가 함께 있어야 한다는 조건은 애플리케이션 레벨에서 강제한다.
  `face_embedding` BLOB NULL COMMENT '얼굴 특징값(사진 원본 저장 금지) (pgvector 512차원). G3는 미사용 — NULL. G4부터 값이 있으면 반드시 생체 동의(consent purpose=biometric)가 있어야 함',
  `registration_status` VARCHAR(30) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING·FILLING·REGISTERED·REJECTED',
  `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '신청 시각',
  `processed_by_account_id` CHAR(36) NULL COMMENT '처리 담당자',
  `processed_at` DATETIME NULL COMMENT '처리 시각',
  `reject_reason` VARCHAR(100) NULL COMMENT '반려 사유',
  PRIMARY KEY (`registration_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='현장 등록 신청';

CREATE TABLE `consent` (
  `consent_id` CHAR(36) NOT NULL COMMENT '동의 식별자',
  `member_id` CHAR(36) NULL COMMENT '회원(등록 완료 후)',
  `registration_id` CHAR(36) NULL COMMENT '현장 신청 단계의 동의',
  `purpose` VARCHAR(30) NOT NULL COMMENT 'welfare_matching·sms·protected_info·biometric',
  `agreed` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '동의 여부',
  -- PM 검토(2026-09-28): agreed_at 기본값이 CURRENT_TIMESTAMP 라서 agreed=false 인 행도 동의 시각이
  -- 찍혔다. 기본값을 없애고(NULL), agreed=true 로 바뀌는 그 순간에만 애플리케이션이 채운다.
  `agreed_at` DATETIME NULL COMMENT '동의 시각. agreed=true 로 바뀔 때만 채움(기본값 없음)',
  `withdrawn_at` DATETIME NULL COMMENT '철회 시각',
  `source` VARCHAR(30) NOT NULL COMMENT '동의 받은 경로',
  PRIMARY KEY (`consent_id`),
  -- PM 검토(2026-09-28): member_id·registration_id 중 정확히 하나만 있어야 하는데 조건이 없었다.
  CONSTRAINT `ck_consent_exactly_one_owner`
    CHECK ((`member_id` IS NOT NULL) <> (`registration_id` IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='목적별 동의';

CREATE TABLE `consent_withdrawal` (
  `withdrawal_id` CHAR(36) NOT NULL COMMENT '철회 요청 식별자',
  `consent_id` CHAR(36) NOT NULL COMMENT '철회 대상 동의',
  `member_id` CHAR(36) NOT NULL COMMENT '요청 주민',
  `purpose` VARCHAR(30) NOT NULL COMMENT '철회 대상 목적',
  `requested_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '요청 시각',
  `processing_status` VARCHAR(30) NOT NULL COMMENT '대기·완료',
  `processed_by_account_id` CHAR(36) NULL COMMENT '처리 담당자',
  `processed_at` DATETIME NULL COMMENT '처리 시각',
  `result_note` VARCHAR(100) NULL COMMENT '처리 결과 메모',
  PRIMARY KEY (`withdrawal_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='동의 철회 요청·처리';

CREATE TABLE `info_change_request` (
  `info_change_request_id` CHAR(36) NOT NULL COMMENT '요청 식별자',
  `member_id` CHAR(36) NOT NULL COMMENT '요청 주민',
  `request_type` VARCHAR(30) NOT NULL COMMENT 'info_change·account_unlock·pin_reset',
  `created_by_type` VARCHAR(30) NOT NULL COMMENT '주민·대행 계정·시스템(잠금 자동 생성)',
  `topic` VARCHAR(30) NULL COMMENT 'household·income·support·housing·farming·protected·other(정보 수정일 때)',
  `summary_text` TEXT NOT NULL COMMENT '주민이 확인한 요약 문장(발화 원문 저장 안 함)',
  `related_program_id` CHAR(36) NULL COMMENT '신청하고 싶은 사업',
  `request_status` VARCHAR(30) NOT NULL DEFAULT 'RECEIVED' COMMENT 'RECEIVED·IN_REVIEW·UPDATED·NO_CHANGE',
  `contacted_at` DATETIME NULL COMMENT '주민 연락 시각(상태와 별도)',
  `proxy_account_id` CHAR(36) NULL COMMENT '대신 접수한 이장님',
  `processed_by_account_id` CHAR(36) NULL COMMENT '처리 담당자',
  `processed_at` DATETIME NULL COMMENT '처리 시각',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '접수 시각',
  PRIMARY KEY (`info_change_request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='정보 수정 요청';

CREATE TABLE `kiosk_session` (
  `session_id` CHAR(36) NOT NULL COMMENT '세션 식별자',
  `device_id` CHAR(36) NOT NULL COMMENT '단말',
  `village_id` CHAR(36) NOT NULL COMMENT '마을(단말 키로 결정)',
  `member_id` CHAR(36) NULL COMMENT '본인 확인된 회원',
  `identity_status` VARCHAR(30) NOT NULL COMMENT 'unverified·verified·locked',
  `trigger` VARCHAR(30) NOT NULL COMMENT 'touch(MVP 기본)·seat_detected·face_detected(최종)',
  `identity_method` VARCHAR(30) NULL COMMENT '본인 확인 방식 PIN(생년월일+4자리, MVP)·FACE(얼굴 인식, 최종)',
  `input_mode` VARCHAR(30) NOT NULL DEFAULT 'TOUCH' COMMENT '진행 방식 TOUCH(MVP 기본)·VOICE(최종 기본). 음성·얼굴 인식에 실패하면 TOUCH로 바뀜',
  `fallback_reason` VARCHAR(30) NULL COMMENT '터치로 바꾼 이유 FACE_FAILED·STT_FAILED·LOW_CONFIDENCE·NO_RESPONSE (MVP처럼 처음부터 터치면 없음)',
  `started_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시작 시각',
  `ended_at` DATETIME NULL COMMENT '종료 시각',
  `end_reason` VARCHAR(30) NULL COMMENT 'button(종료 버튼)·speech(종료 발화)·no_response(대답 없음)·no_touch(터치 없음)·leave(이탈 — 음성·얼굴 모두 없음)',
  `last_activity_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '마지막 요청 시각. 만료 = 이 값 + session.server_idle_minutes(기본 10분). 30초 안 반복 호출은 갱신 생략',
  PRIMARY KEY (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='키오스크 세션';

CREATE TABLE `session_turn` (
  `turn_id` CHAR(36) NOT NULL COMMENT '턴 식별자',
  `session_id` CHAR(36) NOT NULL COMMENT '세션',
  -- PM 검토(2026-09-28): 같은 턴의 kiosk_session.input_mode 는 기본값 TOUCH 인데 이 컬럼만 VOICE 였음(불일치, G3는 전부 터치).
  `input_channel` VARCHAR(30) NOT NULL DEFAULT 'TOUCH' COMMENT '입력 경로 VOICE(발화)·TOUCH(화면 보조 입력). G3는 터치만 있어 기본값 TOUCH, 음성은 G4부터',
  `utterance_text` TEXT NULL COMMENT '발화 원문 — 실패한 턴만 저장',
  `failure_reason` VARCHAR(30) NULL COMMENT '인식 실패·의도 없음 등 실패 사유',
  `intent` VARCHAR(30) NULL COMMENT '1.4 intent 목록 중 하나',
  `slots` VARCHAR(100) NULL COMMENT '뽑아낸 값',
  `confidence` DECIMAL(12,2) NULL COMMENT '인식 신뢰도',
  `response_text` TEXT NULL COMMENT '응답 문장',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '처리 시각',
  PRIMARY KEY (`turn_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='대화 턴';

CREATE TABLE `draft` (
  `draft_id` CHAR(36) NOT NULL COMMENT '초안 식별자(중복방지키 역할)',
  `session_id` CHAR(36) NOT NULL COMMENT '세션',
  `draft_type` VARCHAR(30) NOT NULL COMMENT 'help_request·market_request',
  `payload` TEXT NOT NULL COMMENT '채워진 값',
  `draft_version` INT NOT NULL DEFAULT 1 COMMENT '초안 버전',
  `is_complete` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '필수값이 다 찼는지',
  `submitted_ref` VARCHAR(120) NULL COMMENT '확정으로 만들어진 기록(재확정 시 같은 결과 반환)',
  `expires_at` DATETIME NOT NULL COMMENT '만료 시각(설정값, 기본 30분)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성 시각',
  PRIMARY KEY (`draft_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='초안';

CREATE TABLE `welfare_program` (
  `program_id` CHAR(36) NOT NULL COMMENT '사업 식별자',
  `title` VARCHAR(60) NOT NULL COMMENT '사업 이름',
  `original_text` TEXT NOT NULL COMMENT '원문',
  `source_org` VARCHAR(100) NOT NULL COMMENT '제공 기관',
  `source_ref` VARCHAR(120) NULL COMMENT '원문 주소·문서',
  `as_of` DATE NOT NULL COMMENT '기준일',
  `application_start` DATE NULL COMMENT '신청 시작',
  `application_end` DATE NULL COMMENT '신청 마감',
  `contact_org` VARCHAR(100) NULL COMMENT '문의 기관',
  `contact_phone` VARCHAR(100) NULL COMMENT '문의 전화',
  `contact_place` VARCHAR(100) NULL COMMENT '문의 장소',
  `how_to_apply` VARCHAR(200) NULL COMMENT '신청 방법(원문 그대로)',
  `created_by_account_id` CHAR(36) NOT NULL COMMENT '등록 계정',
  `program_version` INT NOT NULL DEFAULT 1 COMMENT '사업 정보 버전(동시 수정 검사)',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 수정',
  PRIMARY KEY (`program_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='사업 정보';

CREATE TABLE `program_condition` (
  `condition_id` CHAR(36) NOT NULL COMMENT '조건 식별자',
  `program_id` CHAR(36) NOT NULL COMMENT '사업',
  `condition_type` VARCHAR(30) NOT NULL COMMENT 'age·gender·region·residence·household·income·support·housing·farming·protected',
  `is_exclusion` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '제외 조건 여부',
  `spec` TEXT NOT NULL COMMENT '조건 값 구조(min·max·codes 등)',
  `definition_text` TEXT NULL COMMENT '원문이 정한 정의(예: 1인 가구)',
  PRIMARY KEY (`condition_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='사업 조건';

CREATE TABLE `program_target_area` (
  `program_id` CHAR(36) NOT NULL COMMENT '사업',
  `target_type` VARCHAR(30) NOT NULL COMMENT 'region·village',
  `target_code` VARCHAR(30) NOT NULL COMMENT '지역 코드 또는 마을 식별자',
  PRIMARY KEY (`program_id`, `target_type`, `target_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='사업 대상 지역';

CREATE TABLE `program_index` (
  `index_id` CHAR(36) NOT NULL COMMENT '색인 식별자',
  `program_id` CHAR(36) NOT NULL COMMENT '사업',
  `index_version` INT NOT NULL DEFAULT 1 COMMENT '색인 버전',
  `index_payload` VARCHAR(100) NOT NULL COMMENT '검색용 파생 자료',
  `indexed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '갱신 시각',
  PRIMARY KEY (`index_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='검색 색인';

CREATE TABLE `info_answer_log` (
  `answer_log_id` CHAR(36) NOT NULL COMMENT '기록 식별자',
  `session_id` CHAR(36) NULL COMMENT '세션',
  `member_id` CHAR(36) NULL COMMENT '맞춤 안내를 받은 회원',
  `question_text` TEXT NULL COMMENT '질문',
  `program_id` CHAR(36) NULL COMMENT '답의 근거 사업',
  `match_level` VARCHAR(30) NOT NULL COMMENT '일치·추가 확인 필요 등',
  `as_of` DATE NULL COMMENT '근거 자료 기준일',
  `answered_at` DATETIME NOT NULL COMMENT '응답 시각',
  PRIMARY KEY (`answer_log_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='안내 기록';

CREATE TABLE `notice` (
  `notice_id` CHAR(36) NOT NULL COMMENT '공지 식별자',
  `category` VARCHAR(30) NOT NULL COMMENT 'BUS·WELFARE·NOTICE·LOCAL',
  `provider_org` VARCHAR(100) NULL COMMENT '제공 기관',
  `publish_status` VARCHAR(30) NOT NULL COMMENT '초안·검토·게시·중단',
  `current_version_no` INT NOT NULL DEFAULT 1 COMMENT '최신 버전(동시 수정 검사)',
  `published_version_no` INT NULL COMMENT '게시 중인 버전',
  `publish_start` DATETIME NULL COMMENT '게시 시작',
  `publish_end` DATETIME NULL COMMENT '게시 종료',
  `entry_mode` VARCHAR(30) NOT NULL COMMENT '직접·대행',
  `created_by_account_id` CHAR(36) NOT NULL COMMENT '작성 계정',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`notice_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='공지';

CREATE TABLE `notice_target_village` (
  `notice_id` CHAR(36) NOT NULL COMMENT '공지',
  `village_id` CHAR(36) NOT NULL COMMENT '대상 마을',
  PRIMARY KEY (`notice_id`, `village_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='공지 대상 마을';

CREATE TABLE `notice_version` (
  `notice_id` CHAR(36) NOT NULL COMMENT '공지',
  `version_no` INT NOT NULL DEFAULT 1 COMMENT '버전 번호',
  `title` VARCHAR(60) NOT NULL COMMENT '제목',
  `original_text` TEXT NOT NULL COMMENT '원문',
  `easy_description` TEXT NULL COMMENT '쉬운 설명',
  `info_type` VARCHAR(30) NULL COMMENT '정보 종류',
  `source` VARCHAR(100) NULL COMMENT '출처',
  `as_of` DATE NOT NULL COMMENT '기준일',
  `event_date` DATE NULL COMMENT '행사일',
  `event_place` VARCHAR(100) NULL COMMENT '장소',
  `application_deadline` DATETIME NULL COMMENT '신청 마감',
  `preparation` VARCHAR(100) NULL COMMENT '준비물',
  `cost` VARCHAR(100) NULL COMMENT '비용',
  `contact` VARCHAR(100) NULL COMMENT '문의 방법',
  `operating_hours` VARCHAR(100) NULL COMMENT '운영시간',
  `target_conditions` TEXT NULL COMMENT '대상 조건(원문에 있을 때)',
  `how_to_apply` VARCHAR(200) NULL COMMENT '신청 방법',
  `review_status` VARCHAR(30) NOT NULL COMMENT '검토 전·검토 완료·보완 필요',
  `reviewed_by_account_id` CHAR(36) NULL COMMENT '검토자',
  -- PM 검토(2026-09-28): 기본값이 CURRENT_TIMESTAMP 라서 검토 전(초안) 상태에도 검토 시각이 찍혔다.
  -- 기본값을 없애고(NULL), 실제로 검토(API-NTC-08)가 끝날 때만 애플리케이션이 채운다.
  `reviewed_at` DATETIME NULL COMMENT '검토 시각. 검토가 끝났을 때만 채움(기본값 없음)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '작성 시각',
  PRIMARY KEY (`notice_id`, `version_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='공지 버전';

CREATE TABLE `notice_qna` (
  `qna_id` CHAR(36) NOT NULL COMMENT '질문답변 식별자',
  `notice_id` CHAR(36) NOT NULL COMMENT '공지',
  `version_no` INT NOT NULL DEFAULT 1 COMMENT '버전',
  `question` TEXT NOT NULL COMMENT '질문',
  `answer` TEXT NOT NULL COMMENT '답',
  `is_ai_draft` BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'AI 초안 여부',
  `reviewed_by_account_id` CHAR(36) NULL COMMENT '검토자',
  PRIMARY KEY (`qna_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='검토된 질문답변';

CREATE TABLE `notice_event` (
  `notice_event_id` CHAR(36) NOT NULL COMMENT '이벤트 식별자',
  `notice_id` CHAR(36) NULL COMMENT '공지(목록 조회는 없음)',
  `version_no` INT NULL DEFAULT 1 COMMENT '버전',
  `session_id` CHAR(36) NULL COMMENT '키오스크 세션(최소 세션키)',
  `account_id` CHAR(36) NULL COMMENT '관리자 계정',
  `event_type` VARCHAR(30) NOT NULL COMMENT '작성·검토·게시·중단·조회·재생·질문',
  `result` VARCHAR(30) NOT NULL COMMENT '결과',
  `error_code` VARCHAR(30) NULL COMMENT '오류 코드',
  `occurred_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시각',
  PRIMARY KEY (`notice_event_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='공지 이력';

CREATE TABLE `help_request` (
  `help_request_id` CHAR(36) NOT NULL COMMENT '모집 식별자',
  `requester_member_id` CHAR(36) NOT NULL COMMENT '요청자',
  `village_id` CHAR(36) NOT NULL COMMENT '마을(이장님 담당 범위 기준)',
  `task` VARCHAR(100) NOT NULL COMMENT '할 일',
  `task_type` VARCHAR(30) NULL COMMENT 'FARM_WORK·HARVEST·CARRY·HOUSEWORK·ETC',
  `work_date` DATE NOT NULL COMMENT '신청날짜(작업일, 내일 이후)',
  `time_slot` VARCHAR(30) NOT NULL COMMENT 'MORNING·AFTERNOON·ALL_DAY 중 하나. 모집 1건에 시간대 1개',
  `place` VARCHAR(100) NOT NULL COMMENT '공개 장소(비회원도 보는 값)',
  `place_detail` VARCHAR(100) NULL COMMENT '세부 위치(본인 확인한 지원자에게만)',
  `headcount` INT NOT NULL COMMENT '모집 인원(1 이상)',
  `equipment` VARCHAR(100) NULL COMMENT '필요 장비(없으면 "없음")',
  `other_notes` VARCHAR(100) NULL COMMENT '기타 내용',
  `apply_deadline_at` DATETIME NOT NULL COMMENT '지원 마감(작업일 −1일 + 설정 시각)',
  `request_status` VARCHAR(30) NOT NULL DEFAULT 'RECRUITING' COMMENT 'RECRUITING·FULL·CLOSED·CANCELLED·COMPLETED',
  `underfilled` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '인원 부족 마감 여부',
  `request_version` INT NOT NULL DEFAULT 1 COMMENT '동시 변경 검사 버전',
  `cancel_reason` VARCHAR(100) NULL COMMENT '취소 사유',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '확정 시각',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`help_request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='품앗이 모집';

CREATE TABLE `help_application` (
  `application_id` CHAR(36) NOT NULL COMMENT '지원 식별자',
  `help_request_id` CHAR(36) NOT NULL COMMENT '모집',
  `applicant_member_id` CHAR(36) NOT NULL COMMENT '지원자(같은 모집 중복 지원 금지)',
  `applied_request_version` INT NOT NULL DEFAULT 1 COMMENT '지원 당시 모집 버전',
  `application_status` VARCHAR(30) NOT NULL DEFAULT 'APPLIED' COMMENT 'APPLIED·CANCELLED·ATTENDED·NO_SHOW',
  `note` VARCHAR(100) NULL COMMENT '짧은 메모',
  `replaced_application_id` CHAR(36) NULL COMMENT '같은 시간대 지원을 바꾼 경우 원래 지원',
  `cancelled_at` DATETIME NULL COMMENT '지원자가 취소한 시각',
  `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '지원 시각',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`application_id`),
  UNIQUE KEY `uk_help_application_help_request_id_applicant_member_id` (`help_request_id`, `applicant_member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='품앗이 지원';

CREATE TABLE `market_visit` (
  `visit_id` CHAR(36) NOT NULL COMMENT '방문 일정 식별자',
  `mart_id` CHAR(36) NOT NULL COMMENT '마트',
  `village_id` CHAR(36) NOT NULL COMMENT '거래 마을',
  `visit_date` DATE NOT NULL COMMENT '방문일',
  `arrival_time_text` TEXT NULL COMMENT '도착 시간 안내(문구)',
  `order_deadline_at` DATETIME NOT NULL COMMENT '요청 마감(기본 방문일 −3일 18:00). 마감 뒤 주민 변경·취소 불가',
  `visit_status` VARCHAR(30) NOT NULL DEFAULT 'OPEN' COMMENT 'OPEN·CLOSED·DONE·CANCELLED',
  `cancel_reason` VARCHAR(100) NULL COMMENT '취소 사유',
  `created_by_account_id` CHAR(36) NOT NULL COMMENT '등록 계정',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '등록 시각',
  PRIMARY KEY (`visit_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='마트 방문 일정';

CREATE TABLE `market_product` (
  `product_id` CHAR(36) NOT NULL COMMENT '품목 식별자',
  `mart_id` CHAR(36) NOT NULL COMMENT '마트',
  `product_name` VARCHAR(60) NOT NULL COMMENT '품목 이름',
  `spec_capacity` VARCHAR(100) NULL COMMENT '규격 — 용량',
  `spec_package` VARCHAR(100) NULL COMMENT '규격 — 포장 단위',
  `spec_count` VARCHAR(100) NULL DEFAULT '0' COMMENT '규격 — 수량 표기',
  `spec_note` VARCHAR(100) NULL COMMENT '규격 — 기타',
  `category` VARCHAR(30) NULL COMMENT '품목 분류',
  `image_key` VARCHAR(100) NULL COMMENT '사진 파일 이름(상품 코드와 같음, 프론트 정적 자산)',
  `expected_unit_price` INT NULL COMMENT '예상 단가(원). 실제 가격과 다를 수 있음',
  `expected_price_as_of` DATE NULL COMMENT '예상 단가 기준일',
  `is_virtual` BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'G3 가상 자료 여부',
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE COMMENT '사용 여부',
  `updated_by_account_id` CHAR(36) NULL COMMENT '마지막 수정 계정',
  PRIMARY KEY (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='자주 찾는 품목';

CREATE TABLE `market_product_alias` (
  `alias_id` CHAR(36) NOT NULL COMMENT '별칭 식별자',
  `product_id` CHAR(36) NOT NULL COMMENT '정식 품목',
  `alias_text` TEXT NOT NULL COMMENT '부르는 이름',
  PRIMARY KEY (`alias_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='품목 부르는 이름';

CREATE TABLE `market_request` (
  `market_request_id` CHAR(36) NOT NULL COMMENT '요청 식별자',
  `member_id` CHAR(36) NOT NULL COMMENT '요청 주민',
  `visit_id` CHAR(36) NOT NULL COMMENT '방문 일정',
  `memo` VARCHAR(100) NULL COMMENT '요청사항',
  `requested_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '요청 시각',
  PRIMARY KEY (`market_request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='공동구매 요청';

CREATE TABLE `market_request_item` (
  `item_id` CHAR(36) NOT NULL COMMENT '품목 줄 식별자',
  `market_request_id` CHAR(36) NOT NULL COMMENT '요청',
  `product_id` CHAR(36) NULL COMMENT '정식 품목(목록에 없는 요청이면 없음)',
  `requested_name` VARCHAR(100) NULL COMMENT '목록에 없는 물건의 요청 이름',
  `quantity` INT NOT NULL COMMENT '수량',
  `package_unit` VARCHAR(100) NULL COMMENT '포장 단위',
  `capacity_text` TEXT NULL COMMENT '용량 표기',
  `expected_unit_price` INT NULL COMMENT '요청 당시 예상 단가(원) 스냅샷. 목록에 없는 물건이면 없음',
  `line_key` VARCHAR(120) NOT NULL COMMENT '취합표에서 같은 줄로 묶는 키',
  `item_status` VARCHAR(30) NOT NULL DEFAULT 'REQUESTED' COMMENT 'REQUESTED·SENT·READY·OUT_OF_STOCK·CANCELLED·RECEIVED·NOT_RECEIVED',
  `mart_note` VARCHAR(100) NULL COMMENT '마트 회신 메모',
  `received_quantity` INT NULL COMMENT '실제 받은 수량',
  `receipt_note` VARCHAR(100) NULL COMMENT '수령 메모',
  `item_version` INT NOT NULL DEFAULT 1 COMMENT '품목 줄 버전(수량 변경·취소 동시 수정 검사)',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='요청 품목';

CREATE TABLE `notification` (
  `notification_id` CHAR(36) NOT NULL COMMENT '발송 기록 식별자',
  `event_type` VARCHAR(30) NOT NULL COMMENT 'HELP_CLOSED·HELP_ADJUSTED·MARKET_OUT_OF_STOCK 등',
  `recipient_member_id` CHAR(36) NOT NULL COMMENT '받는 사람',
  `template_code` VARCHAR(30) NOT NULL COMMENT '문구 template',
  `related_type` VARCHAR(30) NOT NULL COMMENT '연결 기록 종류',
  `related_id` VARCHAR(100) NOT NULL COMMENT '연결 기록 식별자',
  `notification_status` VARCHAR(30) NOT NULL COMMENT 'queued·sent·failed·skipped_no_consent·mock',
  `scheduled_at` DATETIME NULL COMMENT '예약 시각',
  `sent_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP COMMENT '발송 시각',
  `failure_reason` VARCHAR(100) NULL COMMENT '실패 사유',
  PRIMARY KEY (`notification_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='문자 발송 기록';

CREATE TABLE `audit_log` (
  `audit_log_id` CHAR(36) NOT NULL COMMENT '로그 식별자',
  `stage` VARCHAR(30) NOT NULL COMMENT '초안·확인·저장·외부 회신·권한 거부·오류',
  `actor_type` VARCHAR(30) NOT NULL COMMENT '주민·관리자·시스템',
  `account_id` CHAR(36) NULL COMMENT '관리자 계정',
  `member_id` CHAR(36) NULL COMMENT '주민',
  `session_id` CHAR(36) NULL COMMENT '키오스크 세션',
  `role_snapshot` VARCHAR(30) NULL COMMENT '실행 당시 역할',
  `scope_snapshot` VARCHAR(100) NULL COMMENT '실행 당시 담당 범위',
  `target_type` VARCHAR(30) NULL COMMENT '대상 종류(외래키 없음)',
  `target_id` VARCHAR(100) NULL COMMENT '대상 식별자',
  `result` VARCHAR(30) NOT NULL COMMENT '성공·실패',
  `error_code` VARCHAR(30) NULL COMMENT '오류 코드',
  `occurred_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시각',
  PRIMARY KEY (`audit_log_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='실행·오류 로그';

CREATE TABLE `help_request_event` (
  `help_request_event_id` CHAR(36) NOT NULL COMMENT '이력 식별자',
  `help_request_id` CHAR(36) NOT NULL COMMENT '대상 모집',
  `from_status` VARCHAR(30) NULL COMMENT '이전 상태',
  `to_status` VARCHAR(30) NOT NULL COMMENT '바뀐 상태',
  `change_type` VARCHAR(30) NOT NULL COMMENT '등록·내용 수정·취소·마감·결과 보고·결과 정정',
  `changed_by_member_id` CHAR(36) NULL COMMENT '바꾼 주민(요청자)',
  `changed_by_system` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '자동 마감 여부',
  `reason` VARCHAR(100) NULL COMMENT '사유',
  `occurred_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시각',
  PRIMARY KEY (`help_request_event_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='품앗이 모집 이력';

CREATE TABLE `help_application_event` (
  `help_application_event_id` CHAR(36) NOT NULL COMMENT '이력 식별자',
  `application_id` CHAR(36) NOT NULL COMMENT '대상 지원',
  `from_status` VARCHAR(30) NULL COMMENT '이전 상태',
  `to_status` VARCHAR(30) NOT NULL COMMENT '바뀐 상태',
  `change_type` VARCHAR(30) NOT NULL COMMENT '지원·취소·겹침 전환·모집 취소로 함께 취소·인원 감소 취소(늦게 지원한 순)·참석·불참·결과 정정',
  `changed_by_member_id` CHAR(36) NULL COMMENT '바꾼 주민',
  `reason` VARCHAR(100) NULL COMMENT '사유',
  `occurred_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시각',
  PRIMARY KEY (`help_application_event_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='품앗이 지원 이력';

CREATE TABLE `member_feedback` (
  `feedback_id` CHAR(36) NOT NULL COMMENT '후기·건의 식별자',
  `author_member_id` CHAR(36) NOT NULL COMMENT '작성 주민',
  `proxy_account_id` CHAR(36) NULL COMMENT '대신 입력한 이장님',
  `service_type` VARCHAR(30) NOT NULL COMMENT '품앗이·공동구매',
  `help_request_id` CHAR(36) NULL COMMENT '관련 품앗이 모집',
  `market_visit_id` CHAR(36) NULL COMMENT '관련 마트 방문',
  `counterpart_application_id` CHAR(36) NULL COMMENT '후기에서 가리키는 상대 지원',
  `category` VARCHAR(30) NOT NULL COMMENT '불참·늦음·도구 손상·상품 구성·기타',
  `summary_text` TEXT NOT NULL COMMENT '주민이 확인한 요약 문장',
  `feedback_status` VARCHAR(30) NOT NULL COMMENT '접수·확인 중·처리 완료',
  `handled_by_account_id` CHAR(36) NULL COMMENT '처리한 이장님',
  `resolved_at` DATETIME NULL COMMENT '처리 완료 시각(보존 기준일)',
  `retention_until` DATE NULL COMMENT '보존 만료일(완료 +1년)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '접수 시각',
  PRIMARY KEY (`feedback_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='이용 후기·건의';

CREATE TABLE `market_visit_event` (
  `market_visit_event_id` CHAR(36) NOT NULL COMMENT '이력 식별자',
  `visit_id` CHAR(36) NOT NULL COMMENT '대상 방문 일정',
  `from_status` VARCHAR(30) NULL COMMENT '이전 상태',
  `to_status` VARCHAR(30) NOT NULL COMMENT '바뀐 상태',
  `changed_by_account_id` CHAR(36) NULL COMMENT '바꾼 계정',
  `changed_by_system` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '자동 마감 여부',
  `reason` VARCHAR(100) NULL COMMENT '사유',
  `occurred_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시각',
  PRIMARY KEY (`market_visit_event_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='방문 일정 이력';

CREATE TABLE `market_request_event` (
  `market_request_event_id` CHAR(36) NOT NULL COMMENT '이력 식별자',
  `market_request_id` CHAR(36) NULL COMMENT '대상 요청',
  `item_id` CHAR(36) NULL COMMENT '대상 품목 줄',
  `from_status` VARCHAR(30) NULL COMMENT '이전 상태',
  `to_status` VARCHAR(30) NOT NULL COMMENT '바뀐 상태',
  `changed_by_member_id` CHAR(36) NULL COMMENT '바꾼 주민',
  `changed_by_account_id` CHAR(36) NULL COMMENT '바꾼 마트 담당자',
  `reason` VARCHAR(100) NULL COMMENT '사유(품절 메모 등)',
  `occurred_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시각',
  PRIMARY KEY (`market_request_event_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='요청·품목 이력';

CREATE TABLE `market_cart` (
  `cart_id` CHAR(36) NOT NULL COMMENT '장바구니 식별자',
  `member_id` CHAR(36) NOT NULL COMMENT '주민',
  `visit_id` CHAR(36) NOT NULL COMMENT '방문 일정(제출 전 장바구니는 주민·방문일당 하나)',
  `expires_at` DATETIME NOT NULL COMMENT '요청 마감 시각까지만 유지',
  `submitted_request_id` CHAR(36) NULL COMMENT '확정으로 만들어진 요청. 비어 있으면 제출 전(열린) 장바구니, 채워지면 닫힘. 같은 cart_id 재확정 시 이 요청을 그대로 돌려줌. 제출 전 장바구니는 주민·방문일당 하나(PostgreSQL 부분 유일 인덱스로 강제)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '생성 시각',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`cart_id`),
  UNIQUE KEY `uk_market_cart_submitted_request_id` (`submitted_request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='장바구니';

CREATE TABLE `market_cart_item` (
  `cart_item_id` CHAR(36) NOT NULL COMMENT '줄 식별자',
  `cart_id` CHAR(36) NOT NULL COMMENT '장바구니',
  `product_id` CHAR(36) NULL COMMENT '정식 품목(목록에 있을 때)',
  `requested_name` VARCHAR(100) NULL COMMENT '목록에 없는 물건의 이름',
  `quantity` INT NOT NULL COMMENT '수량',
  `unit_note` VARCHAR(100) NULL COMMENT '포장·용량 메모',
  `memo` VARCHAR(100) NULL COMMENT '요청 메모',
  `added_at` DATETIME NOT NULL COMMENT '담은 시각',
  PRIMARY KEY (`cart_item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='장바구니 줄';

CREATE TABLE `identity_attempt` (
  `attempt_id` CHAR(36) NOT NULL COMMENT '시도 식별자',
  `device_id` CHAR(36) NOT NULL COMMENT '시도한 단말',
  `member_id` CHAR(36) NULL COMMENT '고른 회원(명단에 없으면 없음)',
  `session_id` CHAR(36) NULL COMMENT '키오스크 세션',
  `result` VARCHAR(30) NOT NULL COMMENT '성공·실패',
  `attempted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '시도 시각',
  PRIMARY KEY (`attempt_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='본인 확인 시도';

CREATE TABLE `device_member_lock` (
  `device_id` CHAR(36) NOT NULL COMMENT '단말',
  `member_id` CHAR(36) NOT NULL COMMENT '회원',
  `failed_count` INT NOT NULL DEFAULT 0 COMMENT '이 단말에서의 연속 실패 수',
  `lock_level` VARCHAR(30) NULL COMMENT '1min(5회) · 30min(10회) — 시간이 지나면 자동 해제',
  `locked_until` DATETIME NULL COMMENT '잠금이 풀리는 시각',
  `total_failed_count` INT NOT NULL DEFAULT 0 COMMENT '모든 단말 합계(계정 잠금 판단용)',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`device_id`, `member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='단말 잠금';

CREATE TABLE `pending_save` (
  `pending_id` CHAR(36) NOT NULL COMMENT '대기 식별자',
  `draft_id` CHAR(36) NOT NULL COMMENT '확정하려던 초안',
  `member_id` CHAR(36) NOT NULL COMMENT '주민',
  `request_type` VARCHAR(30) NOT NULL COMMENT '품앗이 모집·품앗이 지원·공동구매 요청',
  `failed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '실패 시각',
  `last_checked_at` DATETIME NULL COMMENT '마지막 확인 시각',
  `pending_status` VARCHAR(30) NOT NULL COMMENT '확인 중·해결됨·확인 필요',
  `resolved_ref` VARCHAR(120) NULL COMMENT '확인된 저장 기록',
  PRIMARY KEY (`pending_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='저장 확인 대기';

CREATE TABLE `collected_source` (
  `collected_id` CHAR(36) NOT NULL COMMENT '수집본 식별자',
  `source_type` VARCHAR(30) NOT NULL COMMENT '크롤링·문서 파일·직접 입력',
  `source_ref` VARCHAR(120) NOT NULL COMMENT '출처 주소 또는 파일 위치',
  `external_key` VARCHAR(120) NULL COMMENT '출처의 원본 식별값(중복 방지)',
  `title` VARCHAR(60) NULL COMMENT '제목',
  `body_text` TEXT NULL COMMENT '뽑아낸 원문',
  `as_of` DATE NULL COMMENT '기준일',
  `fetched_at` DATETIME NOT NULL COMMENT '가져온 시각',
  `review_status` VARCHAR(30) NOT NULL COMMENT '새 자료·검토됨·버림',
  -- PM 검토(2026-09-28): converted_ref 가 자유 문자열이라 공지 버전과 외래키로 연결되지 않았다.
  -- 옮겨간 곳이 공지(notice_version)일 수도, 복지 사업(welfare_program)일 수도 있어(둘 중 하나) 컬럼
  -- 하나로 강제 참조는 못 하므로, 대상별 컬럼을 각각 두고 정확히 하나만(또는 미변환이면 전부 NULL) 채운다.
  `converted_notice_id` CHAR(36) NULL COMMENT '옮겨간 공지(둘 중 하나만)',
  `converted_version_no` INT NULL COMMENT '옮겨간 공지 버전 (converted_notice_id 와 함께)',
  `converted_program_id` CHAR(36) NULL COMMENT '옮겨간 복지 사업(둘 중 하나만)',
  PRIMARY KEY (`collected_id`),
  CONSTRAINT `ck_collected_source_at_most_one_target` CHECK (
    (`converted_notice_id` IS NULL OR `converted_program_id` IS NULL)
    AND (`converted_notice_id` IS NULL) = (`converted_version_no` IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='수집 자료';

-- 외래키 (데이터 사전 v15 「관계·외래키」 94개)
ALTER TABLE `account_village` ADD CONSTRAINT `fk_account_village_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `account_village` ADD CONSTRAINT `fk_account_village_account_id` FOREIGN KEY (`account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `admin_account` ADD CONSTRAINT `fk_admin_account_mart_id` FOREIGN KEY (`mart_id`) REFERENCES `mart` (`mart_id`);
ALTER TABLE `admin_session` ADD CONSTRAINT `fk_admin_session_account_id` FOREIGN KEY (`account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `account_permission` ADD CONSTRAINT `fk_account_permission_account_id` FOREIGN KEY (`account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `app_config` ADD CONSTRAINT `fk_app_config_updated_by_account_id` FOREIGN KEY (`updated_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `kiosk_device` ADD CONSTRAINT `fk_kiosk_device_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `member` ADD CONSTRAINT `fk_member_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `member` ADD CONSTRAINT `fk_member_registration_id` FOREIGN KEY (`registration_id`) REFERENCES `member_registration` (`registration_id`);
ALTER TABLE `member_contact` ADD CONSTRAINT `fk_member_contact_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `member_category_value` ADD CONSTRAINT `fk_member_category_value_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `member_history` ADD CONSTRAINT `fk_member_history_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `member_history` ADD CONSTRAINT `fk_member_history_changed_by_account_id` FOREIGN KEY (`changed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `member_history` ADD CONSTRAINT `fk_member_history_info_change_request_id` FOREIGN KEY (`info_change_request_id`) REFERENCES `info_change_request` (`info_change_request_id`);
ALTER TABLE `member_registration` ADD CONSTRAINT `fk_member_registration_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `member_registration` ADD CONSTRAINT `fk_member_registration_processed_by_account_id` FOREIGN KEY (`processed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `consent` ADD CONSTRAINT `fk_consent_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `consent` ADD CONSTRAINT `fk_consent_registration_id` FOREIGN KEY (`registration_id`) REFERENCES `member_registration` (`registration_id`);
ALTER TABLE `consent_withdrawal` ADD CONSTRAINT `fk_consent_withdrawal_consent_id` FOREIGN KEY (`consent_id`) REFERENCES `consent` (`consent_id`);
ALTER TABLE `consent_withdrawal` ADD CONSTRAINT `fk_consent_withdrawal_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `consent_withdrawal` ADD CONSTRAINT `fk_consent_withdrawal_processed_by_account_id` FOREIGN KEY (`processed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `info_change_request` ADD CONSTRAINT `fk_info_change_request_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `info_change_request` ADD CONSTRAINT `fk_info_change_request_proxy_account_id` FOREIGN KEY (`proxy_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `info_change_request` ADD CONSTRAINT `fk_info_change_request_processed_by_account_id` FOREIGN KEY (`processed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `info_change_request` ADD CONSTRAINT `fk_info_change_request_related_program_id` FOREIGN KEY (`related_program_id`) REFERENCES `welfare_program` (`program_id`);
ALTER TABLE `kiosk_session` ADD CONSTRAINT `fk_kiosk_session_device_id` FOREIGN KEY (`device_id`) REFERENCES `kiosk_device` (`device_id`);
ALTER TABLE `kiosk_session` ADD CONSTRAINT `fk_kiosk_session_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `kiosk_session` ADD CONSTRAINT `fk_kiosk_session_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `session_turn` ADD CONSTRAINT `fk_session_turn_session_id` FOREIGN KEY (`session_id`) REFERENCES `kiosk_session` (`session_id`);
ALTER TABLE `draft` ADD CONSTRAINT `fk_draft_session_id` FOREIGN KEY (`session_id`) REFERENCES `kiosk_session` (`session_id`);
ALTER TABLE `welfare_program` ADD CONSTRAINT `fk_welfare_program_created_by_account_id` FOREIGN KEY (`created_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `program_condition` ADD CONSTRAINT `fk_program_condition_program_id` FOREIGN KEY (`program_id`) REFERENCES `welfare_program` (`program_id`);
ALTER TABLE `program_target_area` ADD CONSTRAINT `fk_program_target_area_program_id` FOREIGN KEY (`program_id`) REFERENCES `welfare_program` (`program_id`);
ALTER TABLE `program_index` ADD CONSTRAINT `fk_program_index_program_id` FOREIGN KEY (`program_id`) REFERENCES `welfare_program` (`program_id`);
ALTER TABLE `info_answer_log` ADD CONSTRAINT `fk_info_answer_log_program_id` FOREIGN KEY (`program_id`) REFERENCES `welfare_program` (`program_id`);
ALTER TABLE `info_answer_log` ADD CONSTRAINT `fk_info_answer_log_session_id` FOREIGN KEY (`session_id`) REFERENCES `kiosk_session` (`session_id`);
ALTER TABLE `info_answer_log` ADD CONSTRAINT `fk_info_answer_log_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `notice` ADD CONSTRAINT `fk_notice_created_by_account_id` FOREIGN KEY (`created_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `notice_target_village` ADD CONSTRAINT `fk_notice_target_village_notice_id` FOREIGN KEY (`notice_id`) REFERENCES `notice` (`notice_id`);
ALTER TABLE `notice_target_village` ADD CONSTRAINT `fk_notice_target_village_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `notice_version` ADD CONSTRAINT `fk_notice_version_notice_id` FOREIGN KEY (`notice_id`) REFERENCES `notice` (`notice_id`);
ALTER TABLE `notice_version` ADD CONSTRAINT `fk_notice_version_reviewed_by_account_id` FOREIGN KEY (`reviewed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `notice_qna` ADD CONSTRAINT `fk_notice_qna_notice_id_version_no` FOREIGN KEY (`notice_id`, `version_no`) REFERENCES `notice_version` (`notice_id`, `version_no`);
-- PM 검토(2026-09-28): 수집 자료 → 공지 버전 / 복지 사업 외래키 추가
ALTER TABLE `collected_source` ADD CONSTRAINT `fk_collected_source_notice_id_version_no` FOREIGN KEY (`converted_notice_id`, `converted_version_no`) REFERENCES `notice_version` (`notice_id`, `version_no`);
ALTER TABLE `collected_source` ADD CONSTRAINT `fk_collected_source_program_id` FOREIGN KEY (`converted_program_id`) REFERENCES `welfare_program` (`program_id`);
ALTER TABLE `notice_qna` ADD CONSTRAINT `fk_notice_qna_reviewed_by_account_id` FOREIGN KEY (`reviewed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `notice_event` ADD CONSTRAINT `fk_notice_event_notice_id` FOREIGN KEY (`notice_id`) REFERENCES `notice` (`notice_id`);
ALTER TABLE `notice_event` ADD CONSTRAINT `fk_notice_event_session_id` FOREIGN KEY (`session_id`) REFERENCES `kiosk_session` (`session_id`);
ALTER TABLE `notice_event` ADD CONSTRAINT `fk_notice_event_account_id` FOREIGN KEY (`account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `help_request` ADD CONSTRAINT `fk_help_request_requester_member_id` FOREIGN KEY (`requester_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `help_request` ADD CONSTRAINT `fk_help_request_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `help_application` ADD CONSTRAINT `fk_help_application_help_request_id` FOREIGN KEY (`help_request_id`) REFERENCES `help_request` (`help_request_id`);
ALTER TABLE `help_application` ADD CONSTRAINT `fk_help_application_applicant_member_id` FOREIGN KEY (`applicant_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `help_application` ADD CONSTRAINT `fk_help_application_replaced_application_id` FOREIGN KEY (`replaced_application_id`) REFERENCES `help_application` (`application_id`);
ALTER TABLE `help_request_event` ADD CONSTRAINT `fk_help_request_event_help_request_id` FOREIGN KEY (`help_request_id`) REFERENCES `help_request` (`help_request_id`);
ALTER TABLE `help_request_event` ADD CONSTRAINT `fk_help_request_event_changed_by_member_id` FOREIGN KEY (`changed_by_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `help_application_event` ADD CONSTRAINT `fk_help_application_event_application_id` FOREIGN KEY (`application_id`) REFERENCES `help_application` (`application_id`);
ALTER TABLE `help_application_event` ADD CONSTRAINT `fk_help_application_event_changed_by_member_id` FOREIGN KEY (`changed_by_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `member_feedback` ADD CONSTRAINT `fk_member_feedback_author_member_id` FOREIGN KEY (`author_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `member_feedback` ADD CONSTRAINT `fk_member_feedback_proxy_account_id` FOREIGN KEY (`proxy_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `member_feedback` ADD CONSTRAINT `fk_member_feedback_help_request_id` FOREIGN KEY (`help_request_id`) REFERENCES `help_request` (`help_request_id`);
ALTER TABLE `member_feedback` ADD CONSTRAINT `fk_member_feedback_counterpart_application_id` FOREIGN KEY (`counterpart_application_id`) REFERENCES `help_application` (`application_id`);
ALTER TABLE `member_feedback` ADD CONSTRAINT `fk_member_feedback_handled_by_account_id` FOREIGN KEY (`handled_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `market_visit` ADD CONSTRAINT `fk_market_visit_mart_id` FOREIGN KEY (`mart_id`) REFERENCES `mart` (`mart_id`);
ALTER TABLE `market_visit` ADD CONSTRAINT `fk_market_visit_village_id` FOREIGN KEY (`village_id`) REFERENCES `village` (`village_id`);
ALTER TABLE `market_visit` ADD CONSTRAINT `fk_market_visit_created_by_account_id` FOREIGN KEY (`created_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `market_product` ADD CONSTRAINT `fk_market_product_mart_id` FOREIGN KEY (`mart_id`) REFERENCES `mart` (`mart_id`);
ALTER TABLE `market_product` ADD CONSTRAINT `fk_market_product_updated_by_account_id` FOREIGN KEY (`updated_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `market_product_alias` ADD CONSTRAINT `fk_market_product_alias_product_id` FOREIGN KEY (`product_id`) REFERENCES `market_product` (`product_id`);
ALTER TABLE `market_request` ADD CONSTRAINT `fk_market_request_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `market_request` ADD CONSTRAINT `fk_market_request_visit_id` FOREIGN KEY (`visit_id`) REFERENCES `market_visit` (`visit_id`);
ALTER TABLE `market_request_item` ADD CONSTRAINT `fk_market_request_item_market_request_id` FOREIGN KEY (`market_request_id`) REFERENCES `market_request` (`market_request_id`);
ALTER TABLE `market_request_item` ADD CONSTRAINT `fk_market_request_item_product_id` FOREIGN KEY (`product_id`) REFERENCES `market_product` (`product_id`);
ALTER TABLE `market_visit_event` ADD CONSTRAINT `fk_market_visit_event_visit_id` FOREIGN KEY (`visit_id`) REFERENCES `market_visit` (`visit_id`);
ALTER TABLE `market_visit_event` ADD CONSTRAINT `fk_market_visit_event_changed_by_account_id` FOREIGN KEY (`changed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `market_request_event` ADD CONSTRAINT `fk_market_request_event_market_request_id` FOREIGN KEY (`market_request_id`) REFERENCES `market_request` (`market_request_id`);
ALTER TABLE `market_request_event` ADD CONSTRAINT `fk_market_request_event_item_id` FOREIGN KEY (`item_id`) REFERENCES `market_request_item` (`item_id`);
ALTER TABLE `market_request_event` ADD CONSTRAINT `fk_market_request_event_changed_by_member_id` FOREIGN KEY (`changed_by_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `market_request_event` ADD CONSTRAINT `fk_market_request_event_changed_by_account_id` FOREIGN KEY (`changed_by_account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `notification` ADD CONSTRAINT `fk_notification_recipient_member_id` FOREIGN KEY (`recipient_member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `audit_log` ADD CONSTRAINT `fk_audit_log_account_id` FOREIGN KEY (`account_id`) REFERENCES `admin_account` (`account_id`);
ALTER TABLE `audit_log` ADD CONSTRAINT `fk_audit_log_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `audit_log` ADD CONSTRAINT `fk_audit_log_session_id` FOREIGN KEY (`session_id`) REFERENCES `kiosk_session` (`session_id`);
ALTER TABLE `member_feedback` ADD CONSTRAINT `fk_member_feedback_market_visit_id` FOREIGN KEY (`market_visit_id`) REFERENCES `market_visit` (`visit_id`);
ALTER TABLE `market_cart` ADD CONSTRAINT `fk_market_cart_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `market_cart` ADD CONSTRAINT `fk_market_cart_visit_id` FOREIGN KEY (`visit_id`) REFERENCES `market_visit` (`visit_id`);
ALTER TABLE `market_cart` ADD CONSTRAINT `fk_market_cart_submitted_request_id` FOREIGN KEY (`submitted_request_id`) REFERENCES `market_request` (`market_request_id`);
ALTER TABLE `market_cart_item` ADD CONSTRAINT `fk_market_cart_item_cart_id` FOREIGN KEY (`cart_id`) REFERENCES `market_cart` (`cart_id`);
ALTER TABLE `market_cart_item` ADD CONSTRAINT `fk_market_cart_item_product_id` FOREIGN KEY (`product_id`) REFERENCES `market_product` (`product_id`);
ALTER TABLE `identity_attempt` ADD CONSTRAINT `fk_identity_attempt_device_id` FOREIGN KEY (`device_id`) REFERENCES `kiosk_device` (`device_id`);
ALTER TABLE `identity_attempt` ADD CONSTRAINT `fk_identity_attempt_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `identity_attempt` ADD CONSTRAINT `fk_identity_attempt_session_id` FOREIGN KEY (`session_id`) REFERENCES `kiosk_session` (`session_id`);
ALTER TABLE `device_member_lock` ADD CONSTRAINT `fk_device_member_lock_device_id` FOREIGN KEY (`device_id`) REFERENCES `kiosk_device` (`device_id`);
ALTER TABLE `device_member_lock` ADD CONSTRAINT `fk_device_member_lock_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `pending_save` ADD CONSTRAINT `fk_pending_save_draft_id` FOREIGN KEY (`draft_id`) REFERENCES `draft` (`draft_id`);
ALTER TABLE `pending_save` ADD CONSTRAINT `fk_pending_save_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
