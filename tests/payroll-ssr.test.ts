import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  redirect: vi.fn(),
  getSessionUser: vi.fn(),
  listAllEmployees: vi.fn(),
  listPaymentMethods: vi.fn(),
  getPayrollCadenceAnchors: vi.fn(),
  getPayrollStartDate: vi.fn(),
  listPayrollOverview: vi.fn(),
  listPayrollPeriods: vi.fn(),
  listPeriods: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/src/components/ui/lib/page", () => ({
  PageContainer: ({ children }: { children: unknown }) => children,
  PageHeader: () => null,
}));
vi.mock("@/src/features/auth/service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/src/features/admin/service", () => ({
  listAllEmployees: mocks.listAllEmployees,
  listPaymentMethods: mocks.listPaymentMethods,
}));
vi.mock("@/src/features/payroll/service", () => ({
  getPayrollCadenceAnchors: mocks.getPayrollCadenceAnchors,
  getPayrollStartDate: mocks.getPayrollStartDate,
  listPayrollOverview: mocks.listPayrollOverview,
  listPayrollPeriods: mocks.listPayrollPeriods,
  listPeriods: mocks.listPeriods,
}));
vi.mock("@/app/payroll/payroll-client", () => ({
  PayrollClient: () => null,
}));

import PayrollPage from "@/app/payroll/page";

function propsOf(node: unknown, predicate: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = propsOf(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof node !== "object" || node === null) return undefined;
  const props = (node as { props?: Record<string, unknown> }).props;
  if (props && predicate(props)) return props;
  return props && "children" in props ? propsOf(props.children, predicate) : undefined;
}

describe("S4: el SSR de /payroll usa la lectura paginada de períodos", () => {
  const firstPageRows = [
    {
      id: "periodo-1",
      sede_id: "sede-1",
      start_date: "2026-10-01",
      end_date: "2026-10-15",
      frequency: "quincenal",
      status: "borrador",
      created_by: "u-admin",
      closed_at: null,
      created_at: "2026-10-01T00:00:00.000Z",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({ get: () => ({ value: "token" }) });
    mocks.getSessionUser.mockResolvedValue({
      user: { id: "u-emp", sede_id: "sede-1" },
      roles: ["empleado"],
    });
    mocks.listAllEmployees.mockResolvedValue([
      { id: "emp-1", user_id: "u-emp", is_active: true },
    ]);
    mocks.listPaymentMethods.mockResolvedValue([]);
    mocks.getPayrollCadenceAnchors.mockResolvedValue({});
    mocks.getPayrollStartDate.mockResolvedValue(null);
    mocks.listPayrollOverview.mockResolvedValue(null);
    mocks.listPayrollPeriods.mockResolvedValue({ rows: firstPageRows, total: 23 });
    mocks.listPeriods.mockRejectedValue(new Error("la lectura exhaustiva no debe usarse en el SSR"));
  });

  it("lee la primera página acotada y entrega filas y total al cliente, sin leer todos los períodos", async () => {
    const tree = await PayrollPage();
    const client = propsOf(tree, (props) => "initialPeriodPage" in props);

    expect(mocks.listPayrollPeriods).toHaveBeenCalledTimes(1);
    expect(mocks.listPayrollPeriods).toHaveBeenCalledWith({ page: 0 });
    expect(mocks.listPeriods).not.toHaveBeenCalled();
    expect(client?.initialPeriods).toEqual(firstPageRows);
    expect(client?.initialPeriodPage).toEqual({ rows: firstPageRows, total: 23 });
  });
});
