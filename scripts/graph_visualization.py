from app.ai.graph import app
# from langchain_teddynote.graphs import visualize_graph


png = app.get_graph().draw_mermaid_png()  # visualize_graph(graph)
with open("graph.png", "wb") as f:
    f.write(png)

print("saved graph.png")

