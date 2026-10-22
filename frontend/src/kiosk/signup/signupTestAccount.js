// 음성 이름 입력 시험 전까지만 쓰는 시연 설정. 성공하면 이 파일을 지운다. 10/21
export const SIGNUP_TEST_NAME = import.meta.env.VITE_SIGNUP_TEST_NAME || '';

export const isSignupTestName = (name) => Boolean(SIGNUP_TEST_NAME) && name === SIGNUP_TEST_NAME;
