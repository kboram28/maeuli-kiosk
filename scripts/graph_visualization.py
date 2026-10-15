"""그래프 이미지 생성

전체 그래프가 커서 확대해도 잘 안 보이므로, 기능별(장터 등) 부분 그래프를 따로 그린다.
실행 중인 그래프(app)는 그대로 두고, 그림만 잘라서 그린다.

실행 (저장소 루트에서):
    python -m scripts.graph_visualization            # 전부
    python -m scripts.graph_visualization market     # 장터만

만들어지는 파일:
    graph.png           전체 그래프 (모든 노드)
    graph_overview.png  전체 흐름 (GROUPS 의 기능은 노드 하나로 접음)
    graph_<기능>.png    기능별 부분 그래프

mermaid.ink 는 그래프가 크면 414 오류가 나므로, mermaid-cli(npx)로 로컬에서 그린다.
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from langchain_core.runnables.graph import Edge, Graph

from app.ai.graph import app

START, END = "__start__", "__end__"
ROOT = Path(__file__).resolve().parent.parent

# 부분 그래프로 따로 그릴 기능: 이름 -> 진입 노드
# 진입 노드에서 END 전까지 이어지는 노드가 모두 그 기능에 속한다.
GROUPS = {
    "village_info": "village_info",  # 마을 정보
    "market": "market",  # 장터 구매
    "pumasi": "pumasi",  # 품앗이
    "member_request": "member_request",  # 회원 요청
}


def group_nodes(graph: Graph, entry: str) -> set[str]:
    """entry 에서 출발해 END 전까지 닿는 노드들"""
    found, todo = {entry}, [entry]
    while todo:
        node = todo.pop()
        for edge in graph.edges:
            if edge.source == node and edge.target not in (END, *found):
                found.add(edge.target)
                todo.append(edge.target)
    return found


def subgraph(graph: Graph, entry: str) -> Graph:
    """기능 하나만: START -> entry -> ... -> END"""
    keep = group_nodes(graph, entry) | {START, END}
    nodes = {k: v for k, v in graph.nodes.items() if k in keep}
    edges = [Edge(START, entry)] + [
        e for e in graph.edges if e.source in keep and e.target in keep and e.source != START
    ]
    return Graph(nodes=nodes, edges=edges)


def overview(graph: Graph) -> Graph:
    """GROUPS 의 기능을 진입 노드 하나로 접은 전체 흐름"""
    hidden = set()
    for entry in GROUPS.values():
        hidden |= group_nodes(graph, entry) - {entry}

    nodes = {k: v for k, v in graph.nodes.items() if k not in hidden}
    for name, entry in GROUPS.items():
        nodes[entry] = nodes[entry]._replace(name=f"{name} ▸")
    edges = [e for e in graph.edges if e.source not in hidden and e.target not in hidden
             and e.source not in GROUPS.values()]
    edges += [Edge(entry, END) for entry in GROUPS.values()]
    return Graph(nodes=nodes, edges=edges)


def render(graph: Graph, filename: str) -> None:
    npx = shutil.which("npx")
    if npx is None:
        sys.exit("npx 를 찾을 수 없습니다. Node.js 를 설치하세요.")

    out = ROOT / filename
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "graph.mmd"
        src.write_text(graph.draw_mermaid(), encoding="utf-8")
        result = subprocess.run(
            [npx, "-y", "@mermaid-js/mermaid-cli", "-i", str(src), "-o", str(out), "-s", "2", "-b", "white"],
            capture_output=True, text=True,
        )
    if result.returncode != 0:
        print(result.stderr)
        if "chrome-headless-shell" in result.stderr:
            print("먼저 실행: npx @puppeteer/browsers install chrome-headless-shell@<위 오류의 버전> "
                  "--path %USERPROFILE%\\.cache\\puppeteer")
        sys.exit(f"{filename} 생성 실패")
    print(f"saved {out}")


def main(targets: list[str]) -> None:
    full = app.get_graph()
    unknown = set(targets) - {"full", "overview", *GROUPS}
    if unknown:
        sys.exit(f"알 수 없는 대상: {', '.join(unknown)} (가능: full, overview, {', '.join(GROUPS)})")

    targets = targets or ["full", "overview", *GROUPS]
    if "full" in targets:
        render(full, "graph.png")
    if "overview" in targets:
        render(overview(full), "graph_overview.png")
    for name, entry in GROUPS.items():
        if name in targets:
            render(subgraph(full, entry), f"graph_{name}.png")


if __name__ == "__main__":
    main(sys.argv[1:])
