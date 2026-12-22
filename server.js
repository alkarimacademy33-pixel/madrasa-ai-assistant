
app.post("/webhook", async (req, res) => {
  console.log("Facebook Webhook Received!");
  console.log(JSON.stringify(req.body, null, 2));

  res.sendStatus(200);

  try {
    const entries = req.body?.entry || [];

    for (const entry of entries) {
      const events = entry?.messaging || [];

      for (const event of events) {
        if (event.message && !event.message.is_echo && event.message.text) {
          const senderId = event.sender.id;
          const text = event.message.text;

          console.log("New Message:", text);

          const draft = await generateBanglaDraft(text);

          messages.unshift({
            id: crypto.randomUUID(),
            senderId,
            incomingText: text,
            suggestedReply: draft,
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
    console.error("Webhook error:", err.message);
  }
});
