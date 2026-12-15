import type { ChatMessage, MessagePage } from "@chat/shared";
import { NotFoundError } from "../errors.ts";
import { isForeignKeyViolation, type Database } from "./database.ts";

/**
 * Data access for messages. Takes bodies that are already validated; deciding
 * what a valid message is belongs to the service layer.
 *
 * History is read in pages using the message id as a cursor ("keyset
 * pagination"): "the 50 messages before id X" is a short walk along the
 * primary key index, however long the history grows. That's how loading stays
 * fast at 100,000 messages and beyond. OFFSET paging would get slower with
 * every page, because Postgres has to step over every skipped row.
 *
 * Every page comes back oldest first, ready to display.
 */
export interface MessagesRepository {
  /** Stores a message. Throws NotFoundError if the user doesn't exist. */
  create(userId: number, body: string): Promise<ChatMessage>;
  /** The newest `limit` messages: what a user sees on joining. */
  listLatest(limit: number): Promise<MessagePage>;
  /** The `limit` messages just before `beforeId`: scrolling back through history. */
  listBefore(beforeId: number, limit: number): Promise<MessagePage>;
  /** Up to `limit` messages after `afterId`: catching up after a reconnect. */
  listAfter(afterId: number, limit: number): Promise<MessagePage>;
}

type MessageRow = {
  id: number;
  user_id: number;
  author_name: string;
  body: string;
  created_at: Date;
};

function toMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    userId: row.user_id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at.toISOString(),
  };
}

const SELECT_MESSAGES = `
  SELECT m.id, m.user_id, u.name AS author_name, m.body, m.created_at
  FROM messages m
  JOIN users u ON u.id = m.user_id`;

/**
 * Each query asks for one row more than the page size. If that extra row
 * comes back, there is more beyond this page; it is then dropped.
 */
function toPage(rows: MessageRow[], limit: number, newestFirst: boolean): MessagePage {
  const pageRows = rows.slice(0, limit);
  if (newestFirst) pageRows.reverse();
  return { messages: pageRows.map(toMessage), hasMore: rows.length > limit };
}

export function createMessagesRepository(db: Database): MessagesRepository {
  return {
    async create(userId, body) {
      let rows: MessageRow[];
      try {
        rows = await db.query<MessageRow>(
          `WITH inserted AS (
             INSERT INTO messages (user_id, body) VALUES ($1, $2)
             RETURNING id, user_id, body, created_at
           )
           SELECT i.id, i.user_id, u.name AS author_name, i.body, i.created_at
           FROM inserted i
           JOIN users u ON u.id = i.user_id`,
          [userId, body],
        );
      } catch (error) {
        // The foreign key on user_id is the check that the author exists, so
        // no separate lookup is needed before every insert.
        if (isForeignKeyViolation(error)) throw new NotFoundError(`No user with id ${userId}.`);
        throw error;
      }
      if (!rows[0]) throw new Error("Insert returned no message");
      return toMessage(rows[0]);
    },

    async listLatest(limit) {
      const rows = await db.query<MessageRow>(
        `${SELECT_MESSAGES} ORDER BY m.id DESC LIMIT $1`,
        [limit + 1],
      );
      return toPage(rows, limit, true);
    },

    async listBefore(beforeId, limit) {
      const rows = await db.query<MessageRow>(
        `${SELECT_MESSAGES} WHERE m.id < $1 ORDER BY m.id DESC LIMIT $2`,
        [beforeId, limit + 1],
      );
      return toPage(rows, limit, true);
    },

    async listAfter(afterId, limit) {
      const rows = await db.query<MessageRow>(
        `${SELECT_MESSAGES} WHERE m.id > $1 ORDER BY m.id ASC LIMIT $2`,
        [afterId, limit + 1],
      );
      return toPage(rows, limit, false);
    },
  };
}
