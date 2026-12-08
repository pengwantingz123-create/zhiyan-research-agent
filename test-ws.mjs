import WebSocket from "ws";

const ws = new WebSocket("ws://localhost:8080");
let sent = false;

const timer = setTimeout(() => {
  console.log("测试超时：120 秒内没有收到模型回答");
  ws.close();
  process.exit(1);
}, 120000);

ws.on("open", () => {
  console.log("WebSocket 连接成功");
});

ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());

  if (msg.type === "status") {
    console.log("Agent 状态已收到");

    if (!sent) {
      sent = true;
      console.log("正在向 Qwen3-8B 发送测试消息...");

      ws.send(JSON.stringify({
        type: "chat.message",
        id: "qwen-test-001",
        data: {
          content: "你好，请用中文介绍一下你自己，并说明你能完成哪些研究任务。"
        }
      }));
    }
  }

  if (msg.type === "chat.message" && msg.data?.type === "agent") {
    console.log("\n========== Agent 模型回答 ==========");
    console.log(msg.data.content);
    console.log("====================================");

    clearTimeout(timer);
    ws.close();
    process.exit(0);
  }

  if (msg.type === "error") {
    console.log("WebSocket 错误：", msg.error);
  }
});

ws.on("error", (err) => {
  console.log("连接错误：", err.message);
  clearTimeout(timer);
  process.exit(1);
});
