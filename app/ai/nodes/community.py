from app.ai.state import AppState
from app.ai.llm import model  # [백엔드 수정] model 을 import 하지 않아 NameError 가 발생해 추가
from app.ai.prompts.prompts_community import COMMUNITY_CHAT_SYSTEM


def community_chat_node(state: AppState):
    text = state.get("user_message", "")

    answer = model.invoke([
        {"role": "system", "content": COMMUNITY_CHAT_SYSTEM},
        {"role": "user", "content": text},
    ])

    return {
        "action": "COMMUNITY_CHAT",
        "response": answer.content,
    }
