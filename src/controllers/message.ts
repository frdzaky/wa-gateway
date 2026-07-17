import { Hono } from "hono";
import { createKeyMiddleware } from "../middlewares/key.middleware";
import { requestValidator } from "../middlewares/validation.middleware";
import { z } from "zod";
import { HTTPException } from "hono/http-exception";
import { whatsapp, whatsappStatuses } from "../whatsapp";

/**
 * Menunggu session siap (status "connected") dengan retry otomatis.
 * Berguna saat session sedang dalam proses reconnect.
 *
 * @param sessionId  - ID session yang ditunggu
 * @param maxRetries - Jumlah maksimal percobaan (default: 3)
 * @param delayMs    - Jeda antar percobaan dalam ms (default: 2000)
 */
async function waitForSessionReady(
  sessionId: string,
  maxRetries = 3,
  delayMs = 5000
): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const status = whatsappStatuses.get(sessionId)?.status;

    if (status === "connected") return; // Session siap, lanjut

    if (status === "disconnected") {
      throw new HTTPException(503, {
        message: `Session "${sessionId}" is disconnected. Please re-scan the QR code.`,
      });
    }

    // Status masih "connecting" — tunggu lalu coba lagi
    console.warn(
      `[${sessionId}] Session not ready (attempt ${attempt}/${maxRetries}), retrying in ${delayMs}ms...`
    );
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  // Habis semua retry, session masih belum connected
  const finalStatus = whatsappStatuses.get(sessionId)?.status ?? "unknown";
  throw new HTTPException(503, {
    message: `Session "${sessionId}" is not ready after ${maxRetries} retries. Current status: ${finalStatus}`,
  });
}

export const createMessageController = () => {
  const sendMessageSchema = z.object({
    session: z.string(),
    to: z.string(),
    text: z.string(),
    is_group: z.boolean().optional(),
  });

  const app = new Hono()
    .basePath("/message")
    /**
     *
     * POST /message/send-text
     *
     */
    .post(
      "/send-text",
      createKeyMiddleware(),
      requestValidator("json", sendMessageSchema),
      async (c) => {
        const payload = c.req.valid("json");
        const isExist = await whatsapp.getSessionById(payload.session);
        if (!isExist) {
          throw new HTTPException(400, {
            message: "Session does not exist",
          });
        }

        // Tunggu session benar-benar ready (retry jika sedang reconnecting)
        await waitForSessionReady(payload.session);

        // Typing indicator tidak boleh crash seluruh request
        try {
          await whatsapp.sendTypingIndicator({
            sessionId: payload.session,
            to: payload.to,
            duration: Math.min(5000, payload.text.length * 100),
            isGroup: payload.is_group,
          });
        } catch (e) {
          console.warn(`[${payload.session}] Typing indicator failed, skipping:`, e);
        }

        const response = await whatsapp.sendText({
          sessionId: payload.session,
          to: payload.to,
          text: payload.text,
          isGroup: payload.is_group,
        });

        return c.json({
          data: response,
        });
      }
    )
    /**
     *
     * POST /message/send-text
     *
     * @deprecated
     * This endpoint is deprecated, use POST /send-text instead
     */
    .get(
      "/send-text",
      createKeyMiddleware(),
      requestValidator("query", sendMessageSchema),
      async (c) => {
        const payload = c.req.valid("query");
        const isExist = await whatsapp.getSessionById(payload.session);
        if (!isExist) {
          throw new HTTPException(400, {
            message: "Session does not exist",
          });
        }

        const response = await whatsapp.sendText({
          sessionId: payload.session,
          to: payload.to,
          text: payload.text,
        });

        return c.json({
          data: response,
        });
      }
    )
    /**
     *
     * POST /message/send-image
     *
     */
    .post(
      "/send-image",
      createKeyMiddleware(),
      requestValidator(
        "json",
        sendMessageSchema.merge(
          z.object({
            image_url: z.string(),
          })
        )
      ),
      async (c) => {
        const payload = c.req.valid("json");
        const isExist = await whatsapp.getSessionById(payload.session);
        if (!isExist) {
          throw new HTTPException(400, {
            message: "Session does not exist",
          });
        }

        await waitForSessionReady(payload.session);

        try {
          await whatsapp.sendTypingIndicator({
            sessionId: payload.session,
            to: payload.to,
            duration: Math.min(5000, payload.text.length * 100),
            isGroup: payload.is_group,
          });
        } catch (e) {
          console.warn(`[${payload.session}] Typing indicator failed, skipping:`, e);
        }

        const response = await whatsapp.sendImage({
          sessionId: payload.session,
          to: payload.to,
          text: payload.text,
          media: payload.image_url,
          isGroup: payload.is_group,
        });

        return c.json({
          data: response,
        });
      }
    )
    /**
     *
     * POST /message/send-document
     *
     */
    .post(
      "/send-document",
      createKeyMiddleware(),
      requestValidator(
        "json",
        sendMessageSchema.merge(
          z.object({
            document_url: z.string(),
            document_name: z.string(),
          })
        )
      ),
      async (c) => {
        const payload = c.req.valid("json");
        const isExist = await whatsapp.getSessionById(payload.session);
        if (!isExist) {
          throw new HTTPException(400, {
            message: "Session does not exist",
          });
        }

        await waitForSessionReady(payload.session);

        try {
          await whatsapp.sendTypingIndicator({
            sessionId: payload.session,
            to: payload.to,
            duration: Math.min(5000, payload.text.length * 100),
            isGroup: payload.is_group,
          });
        } catch (e) {
          console.warn(`[${payload.session}] Typing indicator failed, skipping:`, e);
        }

        const response = await whatsapp.sendDocument({
          sessionId: payload.session,
          to: payload.to,
          text: payload.text,
          media: payload.document_url,
          filename: payload.document_name,
          isGroup: payload.is_group,
        });

        return c.json({
          data: response,
        });
      }
    )
    /**
     *
     * POST /message/send-video
     *
     */
    .post(
      "/send-video",
      createKeyMiddleware(),
      requestValidator(
        "json",
        z.object({
          session: z.string(),
          to: z.string(),
          text: z.string().optional(),
          video_url: z.string(),
          is_group: z.boolean().optional(),
        })
      ),
      async (c) => {
        const payload = c.req.valid("json");
        const isExist = await whatsapp.getSessionById(payload.session);
        if (!isExist) {
          throw new HTTPException(400, {
            message: "Session does not exist",
          });
        }

        await waitForSessionReady(payload.session);

        try {
          await whatsapp.sendTypingIndicator({
            sessionId: payload.session,
            to: payload.to,
            duration: Math.min(5000, (payload.text || "").length * 100),
            isGroup: payload.is_group,
          });
        } catch (e) {
          console.warn(`[${payload.session}] Typing indicator failed, skipping:`, e);
        }

        const response = await whatsapp.sendVideo({
          sessionId: payload.session,
          to: payload.to,
          text: payload.text || "",
          media: payload.video_url,
          isGroup: payload.is_group,
        });

        return c.json({
          data: response,
        });
      }
    )
    /**
     *
     * POST /message/send-sticker
     *
     */
    .post(
      "/send-sticker",
      createKeyMiddleware(),
      requestValidator(
        "json",
        sendMessageSchema.merge(
          z.object({
            image_url: z.string(),
          })
        )
      ),
      async (c) => {
        const payload = c.req.valid("json");
        const isExist = await whatsapp.getSessionById(payload.session);
        if (!isExist) {
          throw new HTTPException(400, {
            message: "Session does not exist",
          });
        }

        const response = await whatsapp.sendSticker({
          sessionId: payload.session,
          to: payload.to,
          media: payload.image_url,
          isGroup: payload.is_group,
        });

        return c.json({
          data: response,
        });
      }
    );

  return app;
};
