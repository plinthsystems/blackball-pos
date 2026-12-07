import type { GameType, SessionStatus, TableStatus } from "@prisma/client";
import type { ConflictRecord, SessionRecord, TableRecord, TransactionClient } from "@/server/repositories/types";

export type InMemoryStore = {
  tables: Map<string, TableRecord>;
  sessions: Map<string, SessionRecord>;
  sessionPlayers: Map<string, Array<{ name: string; position: 1 | 2 }>>;
  sessionPauses: Array<{ id: string; sessionId: string; pausedAt: Date; resumedAt: Date | null }>;
  conflicts: Map<string, ConflictRecord[]>;
  auditLogs: Array<{ action: string; entityId: string }>;
  events: Array<{ name: string; entityId: string }>;
};

export function createStore(): InMemoryStore {
  const tables = new Map<string, TableRecord>([
    table("table_available", "AVAILABLE"),
    table("table_cleaning", "CLEANING"),
    table("table_occupied", "OCCUPIED")
  ]);

  const sessions = new Map<string, SessionRecord>([
    [
      "session_conflicting",
      {
        id: "session_conflicting",
        businessId: "business_1",
        tableId: "table_occupied",
        status: "ACTIVE",
        startedAt: new Date("2026-07-23T10:00:00.000Z"),
        plannedEndAt: new Date("2026-07-23T11:00:00.000Z"),
        ps5MemberCount: null,
        hourlyRateSnapshot: 350
      }
    ]
  ]);

  return {
    tables,
    sessions,
    sessionPlayers: new Map(),
    sessionPauses: [],
    conflicts: new Map([
      [
        "table_occupied",
        [
          {
            id: "booking_1",
            kind: "booking",
            startsAt: new Date("2026-07-23T11:00:00.000Z"),
            endsAt: new Date("2026-07-23T12:00:00.000Z")
          }
        ]
      ]
    ]),
    auditLogs: [],
    events: []
  };
}

function table(id: string, status: TableStatus): [string, TableRecord] {
  return [
    id,
    {
      id,
      businessId: "business_1",
      number: id,
      gameType: "POOL" as GameType,
      status,
      pricingGroup: "standard"
    }
  ];
}

export function createHarnessRepositories(store: InMemoryStore) {
  return {
    tables: {
      async findBoardTables() {
        return [];
      },
      async findByIdForUpdate({ tableId }: { tableId: string }) {
        return store.tables.get(tableId) ?? null;
      },
      async updateStatus({ tableId, status }: { tableId: string; status: TableStatus }) {
        const tableRecord = store.tables.get(tableId);
        if (tableRecord) {
          tableRecord.status = status;
        }
      }
    },
    sessions: {
      async createWalkInSession(input: {
        tableId: string;
        businessId: string;
        startedAt: Date;
        plannedEndAt: Date;
        ps5MemberCount?: number | null;
        hourlyRateSnapshot: number;
        players?: Array<{ name: string; position: 1 | 2 }>;
      }) {
        const sessionId = `session_${store.sessions.size + 1}`;
        store.sessions.set(sessionId, {
          id: sessionId,
          businessId: input.businessId,
          tableId: input.tableId,
          status: "ACTIVE" as SessionStatus,
          startedAt: input.startedAt,
          plannedEndAt: input.plannedEndAt,
          ps5MemberCount: input.ps5MemberCount ?? null,
          hourlyRateSnapshot: input.hourlyRateSnapshot
        });
        store.sessionPlayers.set(sessionId, input.players ?? []);
        return { sessionId };
      },
      async findActiveByTable({ tableId }: { tableId: string }) {
        return [...store.sessions.values()].find((session) => session.tableId === tableId && ["ACTIVE", "PAUSED"].includes(session.status)) ?? null;
      },
      async findByIdForUpdate({ sessionId }: { sessionId: string }) {
        return store.sessions.get(sessionId) ?? null;
      },
      async findConflicts({ tableId, startsAt, endsAt }: { tableId: string; startsAt: Date; endsAt: Date }) {
        return (store.conflicts.get(tableId) ?? []).filter((conflict) => conflict.startsAt < endsAt && conflict.endsAt > startsAt);
      },
      async updateStatus({ sessionId, status }: { sessionId: string; status: SessionStatus }) {
        const session = store.sessions.get(sessionId);
        if (session) {
          session.status = status;
        }
      },
      async extend({ sessionId, newPlannedEndAt }: { sessionId: string; newPlannedEndAt: Date }) {
        const session = store.sessions.get(sessionId);
        if (session) {
          session.plannedEndAt = newPlannedEndAt;
        }
      },
      async end({ sessionId }: { sessionId: string }) {
        const session = store.sessions.get(sessionId);
        if (session) {
          session.status = "COMPLETED" as SessionStatus;
        }
      }
    },
    auditLogs: {
      async record({ action, entityId }: { action: string; entityId: string }) {
        store.auditLogs.push({ action, entityId });
      }
    },
    events: {
      async publish({ name, entityId }: { name: string; entityId: string }) {
        store.events.push({ name, entityId });
      }
    },
    transaction: async <T>(callback: (tx: TransactionClient) => Promise<T>): Promise<T> =>
      callback({
        session: {
          findFirst: (args: { where: { businessId: string; tableId: string; status: string } }) => {
            const session = [...store.sessions.values()].find(
              (s) =>
                s.businessId === args.where.businessId &&
                s.tableId === args.where.tableId &&
                s.status === args.where.status
            );
            return Promise.resolve(session ? { id: session.id } : null);
          }
        },
        sessionPause: {
          create: ({ data }: { data: { sessionId: string; pausedAt: Date; resumedAt?: Date | null } }) => {
            store.sessionPauses.push({ id: `pause_${store.sessionPauses.length + 1}`, sessionId: data.sessionId, pausedAt: data.pausedAt, resumedAt: data.resumedAt ?? null });
            return Promise.resolve({});
          },
          findFirst: ({ where }: { where: { sessionId: string; resumedAt: null } }) => {
            const pause = [...store.sessionPauses].reverse().find((item) => item.sessionId === where.sessionId && item.resumedAt === null);
            return Promise.resolve(pause ?? null);
          },
          findMany: ({ where }: { where: { sessionId: string } }) => Promise.resolve(store.sessionPauses.filter((item) => item.sessionId === where.sessionId)),
          update: ({ where, data }: { where: { id: string }; data: { resumedAt: Date } }) => {
            const pause = store.sessionPauses.find((item) => item.id === where.id);
            if (pause) pause.resumedAt = data.resumedAt;
            return Promise.resolve(pause);
          },
          updateMany: ({ where, data }: { where: { sessionId: string; resumedAt: null }; data: { resumedAt: Date } }) => {
            let count = 0;
            for (const pause of store.sessionPauses) {
              if (pause.sessionId === where.sessionId && pause.resumedAt === null) {
                pause.resumedAt = data.resumedAt;
                count += 1;
              }
            }
            return Promise.resolve({ count });
          }
        }
      } as unknown as TransactionClient)
  };
}
