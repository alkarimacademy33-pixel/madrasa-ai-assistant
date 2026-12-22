
require("dotenv").config();

const express = require("express");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const {
  PORT = 3000,
  ADMIN_PASSWORD,
  VERIFY_TOKEN,
  PAGE_ACCESS_TOKEN,
  GEMINI_API_KEY,
} = process.env;

const messages = [];
const sessions = new Set();

const MADRASA_KNOWLEDGE = `
প্রতিষ্ঠানের নাম: আলহাজ্ব কে এম আব্দুল কারিম (রহিঃ) দাখিল মাদ্রাসা, খুলনা শাখা।
শিক্ষা: দ্বীনি ও আধুনিক শিক্ষার সমন্বয়।
বিভাগ: নূরানী, ইবতেদায়ী, দাখিল ও হিফজ।
শ্রেণি: প্লে গ্রুপ থেকে অষ্টম শ্রেণি।
ব্যবস্থা: আবাসিক, অনাবাসিক ও ডে-কেয়ার।
প্রশিক্ষণ: কম্পিউটার, গ্রাফিক ডিজাইন ও টেইলারিং।
ভর্তি ফি: প্লে থেকে অষ্টম শ্রেণি পর্যন্ত ১,০০০ টাকা।
মাসিক বেতন:
- প্লে ও নার্সারি: ৫০০ টাকা।
- প্রথম থেকে পঞ্চম শ্রেণি: ৮০০ টাকা।
- ষষ্ঠ থেকে অষ্টম শ্রেণি: ৭০০ টাকা।
হিফজ বিভাগের বেতন:
- আবাসিক, খাবার ছাড়া: ১,৫০০ টাকা।
- আবাসিক, খাবারসহ: ৩,৫০০ টাকা।
গুরুত্বপূর্ণ: খাবারসহ ৩,৫০০ টাকা মাসিক কি না, আগে নিশ্চিত করতে হবে।
`;

function requireAdmin(req, res, next) {
  const token = req.headers["x-admin-token"];

  if (!token || !sessions.has(token)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
}

async function generateBanglaDraft(incomingText) {
  if (!GEMINI_API_KEY) {
    return "আসসালামু আলাইকুম। আপনার বার্তাটি আমরা পেয়েছি। বিস্তারিত তথ্যের জন্য অনুগ্রহ করে একটু অপেক্ষা করুন।";
  }

  const prompt = `
আপনি আলহাজ্ব কে এম আব্দুল কারিম (রহিঃ) দাখিল মাদ্রাসা, খুলনা শাখার ভদ্র ও শুদ্ধ বাংলা মেসেজ সহকারী।

নিচের তথ্য অনুযায়ী অভিভাবক বা শিক্ষার্থীর মেসেজের সংক্ষিপ্ত, ভদ্র ও শুদ্ধ বাংলা উত্তর লিখুন।

নিজের থেকে কোনো মনগড়া ফি বা প্রতিশ্রুতি দেবেন না।
হিফজ বিভাগের খাবারসহ ৩,৫০০ টাকার বিষয় এলে এটি মাসিক কি না আগে নিশ্চিত করতে বলবেন।

প্রতিষ্ঠানের তথ্য:
${MADRASA_KNOWLEDGE}

অভিভাবক বা শিক্ষার্থীর মেসেজ:
${incomingText}
`;

  try {
    const url =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
      encodeURIComponent(GEMINI_API_KEY);

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    });

    if (!response.ok) {
      console.error("Gemini API Error:", response.status);
      return "আসসালামু আলাইকুম। আপনার বার্তাটি আমরা পেয়েছি। অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করুন।";
    }

    const data = await response.json();

    return (
      data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
      "আসসালামু আলাইকুম। আপনার বার্তাটি আমরা পেয়েছি।"
    );
  } catch (err) {
    console.error("Gemini Error:", err.message);
    return "আসসালামু আলাইকুম। আপনার বার্তাটি আমরা পেয়েছি।";
  }
}

async function sendMessengerReply(senderId, text) {
  if (!PAGE_ACCESS_TOKEN) {
    throw new Error("PAGE_ACCESS_TOKEN সেট করা নেই।");
  }

  const url =
    "https://graph.facebook.com/v21.0/me/messages?access_token=" +
    encodeURIComponent(PAGE_ACCESS_TOKEN);

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: { id: senderId },
      message: { text },
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.error?.message || "Messenger send failed");
  }

  return data;
}

// Facebook Webhook Verification
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    console.log("Webhook Verification Successful");
    return res.status(200).send(challenge);
  }

  console.log("Webhook Verification Failed");
  return res.sendStatus(403);
});

// Facebook Incoming Messages
app.post("/webhook", async (req, res) => {
  console.log("Facebook Webhook Received!");
  console.log(JSON.stringify(req.body, null, 2));

  // Facebook-কে দ্রুত 200 response দেওয়া হচ্ছে
  res.sendStatus(200);

  try {
    const entries = req.body?.entry || [];

    for (const entry of entries) {
      const events = entry?.messaging || [];

      for (const event of events) {
        if (
          event.message &&
          !event.message.is_echo &&
          event.message.text
        ) {
          const senderId = event.sender.id;
          const incomingText = event.message.text;

          console.log("New Facebook Message:", incomingText);

          const suggestedReply =
            await generateBanglaDraft(incomingText);

          messages.unshift({
            id: crypto.randomUUID(),
            senderId,
            incomingText,
            suggestedReply,
            finalReply: null,
            status: "pending",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });

          console.log("Message saved as pending.");
        }
      }
    }
  } catch (err) {
    console.error("Webhook Error:", err.message);
  }
});

// Admin Login
app.post("/api/login", (req, res) => {
  const { password } = req.body || {};

  if (!ADMIN_PASSWORD || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "ভুল পাসওয়ার্ড" });
  }

  const token = crypto.randomBytes(24).toString("hex");
  sessions.add(token);

  res.json({ token });
});

// Get Messages
app.get("/api/messages", requireAdmin, (req, res) => {
  res.json({ messages });
});

// Approve and Send Reply
app.post("/api/messages/:id/approve", requireAdmin, async (req, res) => {
  const item = messages.find((m) => m.id === req.params.id);

  if (!item) {
    return res.status(404).json({ error: "Message not found" });
  }

  if (item.status !== "pending") {
    return res.status(400).json({ error: "Already processed" });
  }

  const replyText = (
    req.body?.replyText || item.suggestedReply || ""
  ).trim();

  if (!replyText) {
    return res.status(400).json({ error: "Reply text required" });
  }

  try {
    await sendMessengerReply(item.senderId, replyText);

    item.finalReply = replyText;
    item.status = "approved_sent";
    item.updatedAt = new Date().toISOString();

    res.json({ ok: true, message: item });
  } catch (err) {
    item.status = "failed";
    item.updatedAt = new Date().toISOString();

    console.error("Send Reply Error:", err.message);

    res.status(500).json({ error: err.message });
  }
});

// Reject Message
app.post("/api/messages/:id/reject", requireAdmin, (req, res) => {
  const item = messages.find((m) => m.id === req.params.id);

  if (!item) {
    return res.status(404).json({ error: "Message not found" });
  }

  if (item.status !== "pending") {
    return res.status(400).json({ error: "Already processed" });
  }

  item.status = "rejected";
  item.updatedAt = new Date().toISOString();

  res.json({ ok: true, message: item });
});

// Admin Dashboard
app.get("/", (req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Madrasa AI Admin Dashboard</title>
<style>
body{font-family:sans-serif;max-width:900px;margin:24px auto;padding:0 16px;background:#f7f8fa}
.card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:14px}
textarea{width:100%;min-height:80px;margin-top:8px;padding:8px;box-sizing:border-box}
button{padding:9px 14px;margin:5px;cursor:pointer}
.badge{display:inline-block;padding:4px 9px;border-radius:4px;background:#eef;font-size:12px}
</style>
</head>
<body>

<h2>আলহাজ্ব কে এম আব্দুল কারিম (রহিঃ) দাখিল মাদ্রাসা</h2>
<h3>AI Message Admin Dashboard</h3>

<div id="loginBox" class="card">
<input id="pass" type="password" placeholder="Admin Password">
<button onclick="login()">Login</button>
</div>

<div id="appBox" style="display:none">
<button onclick="loadMessages()">Refresh</button>
<h3>Pending Messages</h3>
<div id="pending"></div>
<h3>History (Sent / Rejected)</h3>
<div id="history"></div>
</div>

<script>
let token = "";

async function login(){
  const r = await fetch("/api/login", {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
      password:document.getElementById("pass").value
    })
  });

  const d = await r.json();

  if(!r.ok) return alert(d.error || "Login failed");

  token = d.token;
  document.getElementById("loginBox").style.display="none";
  document.getElementById("appBox").style.display="block";

  loadMessages();
}

async function loadMessages(){
  const r = await fetch("/api/messages", {
    headers:{"x-admin-token":token}
  });

  const d = await r.json();

  if(!r.ok) return alert(d.error || "Load failed");

  const pendingEl = document.getElementById("pending");
  const historyEl = document.getElementById("history");

  pendingEl.innerHTML = "";
  historyEl.innerHTML = "";

  (d.messages || []).forEach(m => {
    const card = document.createElement("div");
    card.className = "card";

    const title = document.createElement("div");
    title.textContent = "PENDING | Sender: " + m.senderId;

    const message = document.createElement("p");
    message.textContent = "মেসেজ: " + m.incomingText;

    if(m.status === "pending"){
      const textarea = document.createElement("textarea");
      textarea.id = "t_" + m.id;
      textarea.value = m.suggestedReply;

      const approveButton = document.createElement("button");
      approveButton.textContent = "Approve & Send";
      approveButton.onclick = () => approve(m.id);

      const rejectButton = document.createElement("button");
      rejectButton.textContent = "Reject";
      rejectButton.onclick = () => rejectMsg(m.id);

      card.append(title, message, textarea, approveButton, rejectButton);
      pendingEl.appendChild(card);
    } else {
      title.textContent = m.status.toUpperCase() + " | Sender: " + m.senderId;

      const reply = document.createElement("p");
      reply.textContent = "উত্তর: " + (m.finalReply || m.suggestedReply);

      card.append(title, message, reply);
      historyEl.appendChild(card);
    }
  });
}

async function approve(id){
  const replyText = document.getElementById("t_" + id).value;

  const r = await fetch("/api/messages/" + id + "/approve", {
    method:"POST",
    headers:{
      "Content-Type":"application/json",
      "x-admin-token":token
    },
    body:JSON.stringify({replyText})
  });

  const d = await r.json();

  if(!r.ok) return alert(d.error || "Send failed");

  alert("উত্তর পাঠানো হয়েছে।");
  loadMessages();
}

async function rejectMsg(id){
  const r = await fetch("/api/messages/" + id + "/reject", {
    method:"POST",
    headers:{"x-admin-token":token}
  });

  const d = await r.json();

  if(!r.ok) return alert(d.error || "Reject failed");

  loadMessages();
}
</script>

</body>
</html>`);
});

// Start Server
app.listen(PORT, () => {
  console.log("Server running on port " + PORT);
});
