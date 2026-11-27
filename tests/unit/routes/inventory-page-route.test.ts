import { beforeEach, describe, expect, it, vi } from "vitest";
import InventoryRoute from "@/app/(admin)/inventory/page";

const prismaMock = vi.hoisted(() => ({
  product: { findMany: vi.fn() }
}));

const authMock = vi.hoisted(() => ({
  getCurrentEmployeeContext: vi.fn()
}));

vi.mock("@/server/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/server/auth/current-employee", () => authMock);
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

describe("InventoryRoute", () => {
  beforeEach(() => {
    authMock.getCurrentEmployeeContext.mockResolvedValue({
      businessId: "biz-1",
      permissions: ["products.manage"]
    });
    prismaMock.product.findMany.mockResolvedValue([]);
  });

  it("loads active non-prepared products including zero-stock items", async () => {
    prismaMock.product.findMany.mockResolvedValue([
      {
        id: "p1",
        name: "Hot Chocolate",
        category: "BEVERAGES",
        priceAmount: 140,
        stockOnHand: 4,
        stockUnit: "servings",
        unitsPerPack: 1,
        stockUpdatedAt: null,
        trackInventory: true
      },
      {
        id: "p2",
        name: "Water Bottle",
        category: "BEVERAGES",
        priceAmount: 20,
        stockOnHand: 4,
        stockUnit: "bottles",
        unitsPerPack: 1,
        stockUpdatedAt: null,
        trackInventory: true
      },
      {
        id: "p3",
        name: "Sprite 300",
        category: "BEVERAGES",
        priceAmount: 40,
        stockOnHand: 0,
        stockUnit: "units",
        unitsPerPack: 1,
        stockUpdatedAt: null,
        trackInventory: false
      },
      {
        id: "p4",
        name: "Marlboro shift stellar",
        category: "CIGARETTES",
        priceAmount: 20,
        stockOnHand: 10,
        stockUnit: "sticks",
        unitsPerPack: 20,
        stockUpdatedAt: null,
        trackInventory: true
      }
    ]);

    const page = await InventoryRoute() as { props: { products: Array<{ name: string }> } };

    expect(prismaMock.product.findMany).toHaveBeenCalledWith({
      where: {
        businessId: "biz-1",
        active: true,
        category: { in: ["CIGARETTES", "BEVERAGES"] }
      },
      orderBy: [{ category: "asc" }, { name: "asc" }]
    });
    expect(page.props.products.map((product) => product.name)).toEqual(["Water Bottle", "Sprite 300"]);
  });
});
