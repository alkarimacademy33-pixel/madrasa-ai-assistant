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

// ইন-মেমোরি স্টোর (প্রোডাকশনে SQLite/PostgreSQL ব্যবহার করুন)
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
- আবাসিক, খাবারসহ: ৩,৫০০ টাকা। (গুরুত্বপূর্ণ: এটি মাসিক কি না, আগে নিশ্চিত করতে হবে।)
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
আপনি "আলহাজ্ব কে এম আব্দুল কারিম (রহিঃ) দাখিল মাদ্রাসা, খুলনা শাখা"-এর ভদ্র ও শুদ্ধ বাংলা মেসেজ সহকারী।
নিচের তথ্য অনুযায়ী অভিভাবক বা শিক্ষার্থীর মেসেজের একটি সংক্ষিপ্ত, ভদ্র ও শুদ্ধ বাংলা খসড়া উত্তর লিখুন।
যদি হিফজ বিভাগের খাবারসহ ৩,৫০০ টাকার বিষয় আসে, তবে স্পষ্টভাবে উল্লেখ করুন যে এটি মাসিক কি না তা আগে নিশ্চিত করতে হবে।
নিজের থেকে কোনো মনগড়া ফি বা প্রতিশ্রুতি দেবেন না।

তথ্য:
${MADRASA_KNOWLEDGE}

অভিভাবক/শিক্ষার্থীর মেসেজ:
${incomingText}
`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
    }),
  });

  if (!response.ok) {
    return "আসসালামু আলাইকুম। আপনার বার্তাটি আমরা পেয়েছি; অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করুন।";
  }

  const data = await response.json();
  return (
    data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
    "আসসালামু আলাইকুম। আপনার বার্তাটি আমরা পেয়েছি।"
  );
}

async function sendMessengerReply(senderId, text) {
  const url = `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(PAGE_ACCESS_TOKEN)}`;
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

// Webhook Verification (GET)
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// Receive Incoming Messages (POST) - কখনোই সরাসরি রিপ্লাই পাঠানো হবে না
app.post("/webhook", async (req, res) => {
  res.sendStatus(200);

  try {
    const entries = req.body?.entry || [];
    for (const entry of entries) {
      const events = entry?.messaging || [];
      for (const event of events) {
        if (event.message && !event.message.is_echo && event.message.text) {
          const senderId = event.sender.id;
          const text = event.message.text;
          const draft = await generateBanglaDraft(text);

          messages.unshift({
            id: crypto.randomUUID(),
            senderId,
            incomingText: text,
            suggestedReply: draft,
            finalReply: null,
            status: "pending", // pending | approved_sent | rejected | failed
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }
  } catch (err) {
    console.error("Webhook error:", err.message);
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

// Approve (with optional edited reply) -> শুধুমাত্র এখানেই Messenger-এ পাঠানো হয়
app.post("/api/messages/:id/approve", requireAdmin, async (req, res) => {
  const item = messages.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Message not found" });
  if (item.status !== "pending") {
    return res.status(400).json({ error: "Already processed" });
  }

  const replyText = (req.body?.replyText || item.suggestedReply || "").trim();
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
    res.status(500).json({ error: err.message });
  }
});

// Reject -> পাঠানো হবে না
app.post("/api/messages/:id/reject", requireAdmin, (req, res) => {
  const item = messages.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Message not found" });
  if (item.status !== "pending") {
    return res.status(400).json({ error: "Already processed" });
  }

  item.status = "rejected";
  item.updatedAt = new Date().toISOString();
  res.json({ ok: true, message: item });
});

// Simple Admin Dashboard UI
app.get("/", (req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Admin Approval Dashboard</title>
  <style>
    body{font-family:sans-serif;max-width:900px;margin:24px auto;padding:0 16px;background:#f7f8fa}
    .card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:14px}
    textarea{width:100%;min-height:80px;margin-top:8px;padding:8px}
    button{padding:8px 14px;margin-right:8px;cursor:pointer}
    .badge{display:inline-block;padding:2px 8px;border-radius:4px;background:#eef;font-size:12px}
  </style>
</head>
<body>
  <h2>আলহাজ্ব কে এম আব্দুল কারিম (রহিঃ) দাখিল মাদ্রাসা — Admin Dashboard</h2>
  <div id="loginBox" class="card">
    <input id="pass" type="password" placeholder="Admin Password" />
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
      const r = await fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:document.getElementById("pass").value})});
      const d = await r.json();
      if(!r.ok) return alert(d.error || "Login failed");
      token = d.token;
      document.getElementById("loginBox").style.display="none";
      document.getElementById("appBox").style.display="block";
      loadMessages();
    }
    async function loadMessages(){
      const r = await fetch("/api/messages",{headers:{"x-admin-token":token}});
      const d = await r.json();
      const pendingEl = document.getElementById("pending");
      const historyEl = document.getElementById("history");
      pendingEl.innerHTML = "";
      historyEl.innerHTML = "";
      (d.messages || []).forEach(m => {
        if(m.status === "pending"){
          pendingEl.innerHTML += \`
            <div class="card">
              <div><span class="badge">PENDING</span> Sender: \${m.senderId}</div>
              <p><b>মেসেজ:</b> \${m.incomingText}</p>
              <textarea id="t_\${m.id}">\${m.suggestedReply}</textarea>
              <div style="margin-top:8px">
                <button onclick="approve('\${m.id}')">Approve & Send</button>
                <button onclick="rejectMsg('\${m.id}')">Reject</button>
              </div>
            </div>\`;
        } else {
          historyEl.innerHTML += \`
            <div class="card">
              <div><span class="badge">\${m.status.toUpperCase()}</span> Sender: \${m.senderId}</div>
              <p><b>মেসেজ:</b> \${m.incomingText}</p>
              <p><b>উত্তর:</b> \${m.finalReply || m.suggestedReply}</p>
            </div>\`;
        }
      });
    }
    async function approve(id){
      const replyText = document.getElementById("t_"+id).value;
      const r = await fetch("/api/messages/"+id+"/approve",{method:"POST",headers:{"Content-Type":"application/json","x-admin-token":token},body:JSON.stringify({replyText})});
      const d = await r.json();
      if(!r.ok) return alert(d.error);
      loadMessages();
    }
    async function rejectMsg(id){
      await fetch("/api/messages/"+id+"/reject",{method:"POST",headers:{"x-admin-token":token}});
      loadMessages();
    }
  </script>
</body>
</html>`);
});

app.listen(PORT, () => console.log(\`Server running on port \${PORT}\`));
