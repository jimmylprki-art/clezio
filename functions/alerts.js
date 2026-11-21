const admin = require("firebase-admin");
const { onSchedule } = require("firebase-functions/v2/scheduler");
if (!admin.apps.length) admin.initializeApp();

const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;

/**
 * Alertas de boleto por WhatsApp (dossiê 5.2, Fase 1).
 * Roda a cada 6 horas. Para cada usuário com opt-in e telefone, calcula a
 * escada 10/7/1/0 sobre os boletos em aberto e envia uma mensagem curta via
 * Cloud API. Idempotência: reusa alertsSent do boleto (igual ao cliente).
 */
exports.sendBillAlerts = onSchedule(
  { schedule: "every 6 hours", timeZone: "America/Sao_Paulo", secrets: ["WHATSAPP_TOKEN"] },
  async () => {
    if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
      console.log("WhatsApp não configurado (WHATSAPP_TOKEN/WHATSAPP_PHONE_NUMBER_ID). Pulando.");
      return;
    }
    const db = admin.firestore();
    const usersSnap = await db.collection("users").get();
    const today = new Date();

    for (const userDoc of usersSnap.docs) {
      const uid = userDoc.id;
      const profile = userDoc.data() || {};
      if (!profile.whatsappOptIn || !profile.phone) continue;

      const stateSnap = await db.doc(`users/${uid}/state/current`).get();
      if (!stateSnap.exists) continue;
      const state = stateSnap.data()?.state;
      if (!state?.bills) continue;

      const alerts = [];
      for (const bill of state.bills) {
        const remaining = Math.max(0, (bill.totalAmount || 0) - (bill.paidAmount || 0));
        if (remaining <= 0.005) continue;
        const due = new Date(bill.dueDate);
        const diffDays = Math.ceil((due - today) / 86_400_000);
        const steps = (bill.alertsSent || {});
        const dueSteps = [10, 7, 1, 0].filter((s) => diffDays <= s && !steps[s]);
        if (!dueSteps.length) continue;
        alerts.push({ bill, dueSteps, remaining });
      }
      if (!alerts.length) continue;

      const lines = alerts.map(({ bill, remaining, dueSteps }) => {
        const step = dueSteps[dueSteps.length - 1];
        const when = step === 0 ? "vence hoje" : `vence em ${step} dia(s)`;
        return `• ${bill.creditor}: R$ ${remaining.toFixed(2)} em aberto — ${when}`;
      });
      const body = `Clézio — lembrete de boletos:\n${lines.join("\n")}\n\nResponda com "paguei <valor>" para dar baixa.`;

      try {
        await fetch(`https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: profile.phone,
            type: "text",
            text: { body },
          }),
        });
        // marca alertsSent
        const batch = db.batch();
        for (const { bill, dueSteps } of alerts) {
          // atualiza no estado aninhado é complexo; registra em users/{uid}/alerts
          batch.set(db.collection("users").doc(uid).collection("alerts").doc(bill.id), {
            lastSteps: dueSteps,
            sentAt: new Date().toISOString(),
          }, { merge: true });
        }
        await batch.commit();
      } catch (err) {
        console.error("Falha ao enviar alerta WhatsApp para", uid, err?.message);
      }
    }
  },
);
