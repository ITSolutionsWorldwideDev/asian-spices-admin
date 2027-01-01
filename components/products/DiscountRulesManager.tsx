"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Table from "@/components/common/pagination/datatable";
import { useToast } from "@/components/ui";
import {
  DISCOUNT_RULE_TYPE_LABELS,
  DISCOUNT_RULE_TYPES,
  type DiscountRuleType,
} from "@/lib/discounts/types";

type LookupItem = { id: string; name: string; sku?: string; email?: string };

type RuleRow = {
  id: string;
  name: string;
  rule_type: DiscountRuleType;
  status: number;
  starts_at: string | null;
  ends_at: string | null;
};

const emptyForm = {
  name: "",
  rule_type: "quantity_tier" as DiscountRuleType,
  status: "0",
  starts_at: "",
  ends_at: "",
  amount_type: "percentage",
  amount_value: "",
  customer_scope: "all",
  customer_type: "B2C",
  customer_id: "",
  coupon_code: "",
  min_order_amount: "",
  buy_qty: "1",
  get_qty: "1",
  get_discount_percent: "100",
  required_qty: "3",
  deal_price: "",
  target_scope: "all",
  product_ids: [] as string[],
  category_ids: [] as string[],
  tiers: [{ min_qty: "5", discount_percent: "5" }],
};

export default function DiscountRulesManager() {
  const { showToast } = useToast();
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [productQuery, setProductQuery] = useState("");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [productOptions, setProductOptions] = useState<LookupItem[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<LookupItem[]>([]);
  const [customerOptions, setCustomerOptions] = useState<LookupItem[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<LookupItem[]>([]);

  const fetchRules = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/discounts?search=${encodeURIComponent(search)}`);
      const data = await res.json();
      setRules(data.items || []);
    } catch {
      showToast("error", "Could not load discount rules.");
    } finally {
      setLoading(false);
    }
  }, [search, showToast]);

  useEffect(() => {
    fetchRules();
  }, [fetchRules]);

  const loadLookups = useCallback(async (type: string, q: string) => {
    const res = await fetch(
      `/api/discounts/lookups?type=${type}&q=${encodeURIComponent(q)}`,
    );
    const data = await res.json();
    return (data.items || []) as LookupItem[];
  }, []);

  useEffect(() => {
    if (!showModal) return;
    loadLookups("products", productQuery).then(setProductOptions).catch(() => {});
  }, [showModal, productQuery, loadLookups]);

  useEffect(() => {
    if (!showModal) return;
    loadLookups("categories", categoryQuery).then(setCategoryOptions).catch(() => {});
  }, [showModal, categoryQuery, loadLookups]);

  useEffect(() => {
    if (!showModal) return;
    loadLookups("customers", customerQuery).then(setCustomerOptions).catch(() => {});
  }, [showModal, customerQuery, loadLookups]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setSelectedProducts([]);
    setShowModal(true);
  };

  const openEdit = async (id: string) => {
    const res = await fetch(`/api/discounts/${id}`);
    const data = await res.json();
    if (!res.ok) {
      showToast("error", data.error || "Could not load this rule.");
      return;
    }
    const item = data.item;
    if (item.rule_type === "simple") {
      showToast(
        "error",
        "Percentage, euro, and sale price discounts are set on the product form.",
      );
      return;
    }
    setEditingId(id);
    setForm({
      name: item.name || "",
      rule_type: item.rule_type,
      status: String(item.status ?? 0),
      starts_at: item.starts_at ? String(item.starts_at).slice(0, 16) : "",
      ends_at: item.ends_at ? String(item.ends_at).slice(0, 16) : "",
      amount_type: item.amount_type || "percentage",
      amount_value: item.amount_value != null ? String(item.amount_value) : "",
      customer_scope: item.customer_scope || "all",
      customer_type: item.customer_type || "B2C",
      customer_id: item.customer_id || "",
      coupon_code: item.coupon_code || "",
      min_order_amount:
        item.min_order_amount != null ? String(item.min_order_amount) : "",
      buy_qty: item.buy_qty != null ? String(item.buy_qty) : "1",
      get_qty: item.get_qty != null ? String(item.get_qty) : "1",
      get_discount_percent:
        item.get_discount_percent != null ? String(item.get_discount_percent) : "100",
      required_qty: item.required_qty != null ? String(item.required_qty) : "3",
      deal_price: item.deal_price != null ? String(item.deal_price) : "",
      target_scope: item.target_scope || "all",
      product_ids: item.product_ids || [],
      category_ids: item.category_ids || [],
      tiers:
        item.tiers?.length > 0
          ? item.tiers.map((tier: any) => ({
              min_qty: String(tier.min_qty),
              discount_percent: String(tier.discount_percent),
            }))
          : [{ min_qty: "5", discount_percent: "5" }],
    });

    if (item.product_ids?.length) {
      const lookup = await fetch(
        `/api/discounts/lookups?ids=${item.product_ids.join(",")}`,
      );
      const lookupData = await lookup.json();
      setSelectedProducts(lookupData.items || []);
    } else {
      setSelectedProducts([]);
    }
    setShowModal(true);
  };

  const toggleProduct = (item: LookupItem) => {
    setForm((prev) => {
      const exists = prev.product_ids.includes(item.id);
      return {
        ...prev,
        product_ids: exists
          ? prev.product_ids.filter((id) => id !== item.id)
          : [...prev.product_ids, item.id],
        target_scope: "products",
      };
    });
    setSelectedProducts((prev) => {
      const exists = prev.some((p) => p.id === item.id);
      return exists ? prev.filter((p) => p.id !== item.id) : [...prev, item];
    });
  };

  const toggleCategory = (id: string) => {
    setForm((prev) => {
      const exists = prev.category_ids.includes(id);
      return {
        ...prev,
        category_ids: exists
          ? prev.category_ids.filter((item) => item !== id)
          : [...prev.category_ids, id],
        target_scope: "categories",
      };
    });
  };

  const saveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...form,
      status: Number(form.status),
      amount_value: form.amount_value === "" ? null : Number(form.amount_value),
      min_order_amount:
        form.min_order_amount === "" ? 0 : Number(form.min_order_amount),
      buy_qty: Number(form.buy_qty),
      get_qty: Number(form.get_qty),
      get_discount_percent: Number(form.get_discount_percent),
      required_qty: Number(form.required_qty),
      deal_price: form.deal_price === "" ? null : Number(form.deal_price),
      starts_at: form.starts_at || null,
      ends_at: form.ends_at || null,
      tiers: form.tiers.map((tier) => ({
        min_qty: Number(tier.min_qty),
        discount_percent: Number(tier.discount_percent),
      })),
    };

    const res = await fetch(editingId ? `/api/discounts/${editingId}` : "/api/discounts", {
      method: editingId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast("error", data.error || "Could not save discount rule.");
      return;
    }
    showToast("success", editingId ? "Discount rule updated." : "Discount rule saved.");
    setShowModal(false);
    fetchRules();
  };

  const deleteRule = async (id: string) => {
    if (!confirm("Delete this discount rule?")) return;
    const res = await fetch(`/api/discounts/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast("error", data.error || "Could not delete discount rule.");
      return;
    }
    showToast("success", "Discount rule deleted.");
    fetchRules();
  };

  const columns = useMemo(
    () => [
      { title: "Name", dataIndex: "name" },
      {
        title: "Type",
        dataIndex: "rule_type",
        render: (value: DiscountRuleType) => DISCOUNT_RULE_TYPE_LABELS[value] || value,
      },
      {
        title: "Status",
        dataIndex: "status",
        render: (status: number) => (
          <span
            className={`px-2 py-1 rounded-full text-white text-xs font-semibold ${
              Number(status) === 1 ? "bg-green-600" : "bg-gray-500"
            }`}
          >
            {Number(status) === 1 ? "Active" : "Inactive"}
          </span>
        ),
      },
      {
        title: "Action",
        dataIndex: "id",
        render: (id: string) => (
          <div className="flex gap-2">
            <button
              className="text-blue-600 text-sm"
              onClick={() => openEdit(id)}
            >
              Edit
            </button>
            <button
              className="text-red-600 text-sm"
              onClick={() => deleteRule(id)}
            >
              Delete
            </button>
          </div>
        ),
      },
    ],
    [],
  );

  const needsProducts =
    form.rule_type === "bundle" ||
    form.target_scope === "products" ||
    form.rule_type === "n_for_price";
    // form.rule_type === "build_your_own"; // keep for later

  return (
    <div className="page-wrapper">
      <div className="content">
        <div className="page-header flex flex-wrap justify-between items-center gap-3 mb-4">
          <div>
            <h4 className="text-lg font-semibold">Discount Rules</h4>
            <h6 className="text-gray-500">
              New rules stay inactive until you turn them on. Percentage, euro,
              and sale price discounts stay on the product form. Existing product
              discounts and promo codes keep working as they do now.
            </h6>
          </div>
          <button
            onClick={openCreate}
            className="px-4 py-2 bg-blue-600 text-white rounded text-sm font-medium"
          >
            New discount
          </button>
        </div>

        <div className="card table-list-card mb-4">
          <div className="card-header">
            <input
              placeholder="Search discount rules..."
              className="px-3 py-2 border rounded text-sm w-full max-w-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="card-body">
            {loading ? (
              <div className="flex items-center justify-center py-24">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-black" />
              </div>
            ) : (
              <Table columns={columns} dataSource={rules} rowKey="id" />
            )}
          </div>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4 overflow-y-auto">
          <div className="bg-white text-black rounded-lg p-6 max-w-2xl w-full shadow-xl my-8">
            <h4 className="text-lg font-bold mb-4">
              {editingId ? "Edit discount" : "New discount"}
            </h4>
            <form onSubmit={saveRule} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="text-sm">
                  Name
                  <input
                    required
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label className="text-sm">
                  Type
                  <select
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.rule_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rule_type: e.target.value as DiscountRuleType,
                        target_scope:
                          e.target.value === "bundle" ? "products" : form.target_scope,
                      })
                    }
                  >
                    {DISCOUNT_RULE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {DISCOUNT_RULE_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {form.rule_type === "quantity_tier" && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Quantity tiers</p>
                  {form.tiers.map((tier, index) => (
                    <div key={index} className="grid grid-cols-2 gap-3">
                      <input
                        type="number"
                        placeholder="Min qty"
                        className="border rounded px-3 py-2 text-sm"
                        value={tier.min_qty}
                        onChange={(e) => {
                          const tiers = [...form.tiers];
                          tiers[index] = { ...tier, min_qty: e.target.value };
                          setForm({ ...form, tiers });
                        }}
                      />
                      <input
                        type="number"
                        placeholder="% off"
                        className="border rounded px-3 py-2 text-sm"
                        value={tier.discount_percent}
                        onChange={(e) => {
                          const tiers = [...form.tiers];
                          tiers[index] = { ...tier, discount_percent: e.target.value };
                          setForm({ ...form, tiers });
                        }}
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    className="text-sm text-blue-600"
                    onClick={() =>
                      setForm({
                        ...form,
                        tiers: [...form.tiers, { min_qty: "", discount_percent: "" }],
                      })
                    }
                  >
                    Add tier
                  </button>
                </div>
              )}

              {form.rule_type === "buy_x_get_y" && (
                <div className="space-y-2">
                <p className="text-xs text-gray-500">
                  The customer pays for the Buy quantity and receives extra free bags. Buy 5, Get 2 free means pay for 5 and send 2 extra bags. No price discount is applied.
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <label className="text-sm">
                    Buy
                    <input
                      type="number"
                      className="mt-1 w-full border rounded px-3 py-2 text-sm"
                      value={form.buy_qty}
                      onChange={(e) => setForm({ ...form, buy_qty: e.target.value })}
                    />
                  </label>
                  <label className="text-sm">
                    Get
                    <input
                      type="number"
                      className="mt-1 w-full border rounded px-3 py-2 text-sm"
                      value={form.get_qty}
                      onChange={(e) => setForm({ ...form, get_qty: e.target.value })}
                    />
                  </label>
                  <label className="text-sm">
                    Get % off
                    <input
                      type="number"
                      className="mt-1 w-full border rounded px-3 py-2 text-sm"
                      value={form.get_discount_percent}
                      onChange={(e) =>
                        setForm({ ...form, get_discount_percent: e.target.value })
                      }
                    />
                  </label>
                </div>
                </div>
              )}

              {(form.rule_type === "n_for_price" ||
                // form.rule_type === "build_your_own" || // keep for later
                form.rule_type === "bundle") && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {form.rule_type !== "bundle" && (
                    <label className="text-sm">
                      Items needed
                      <input
                        type="number"
                        className="mt-1 w-full border rounded px-3 py-2 text-sm"
                        value={form.required_qty}
                        onChange={(e) =>
                          setForm({ ...form, required_qty: e.target.value })
                        }
                      />
                    </label>
                  )}
                  <label className="text-sm">
                    Deal price (€)
                    <input
                      type="number"
                      step="0.01"
                      className="mt-1 w-full border rounded px-3 py-2 text-sm"
                      value={form.deal_price}
                      onChange={(e) => setForm({ ...form, deal_price: e.target.value })}
                    />
                  </label>
                  {form.rule_type === "bundle" && (
                    <label className="text-sm">
                      Or % / € off
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        <select
                          className="border rounded px-3 py-2 text-sm"
                          value={form.amount_type}
                          onChange={(e) =>
                            setForm({ ...form, amount_type: e.target.value })
                          }
                        >
                          <option value="percentage">Percentage</option>
                          <option value="fixed">Euro amount</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          className="border rounded px-3 py-2 text-sm"
                          value={form.amount_value}
                          onChange={(e) =>
                            setForm({ ...form, amount_value: e.target.value })
                          }
                        />
                      </div>
                    </label>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="text-sm">
                  Who gets it
                  <select
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.customer_scope}
                    onChange={(e) =>
                      setForm({ ...form, customer_scope: e.target.value })
                    }
                  >
                    <option value="all">All customers</option>
                    <option value="customer_type">Customer group</option>
                    <option value="customer">One customer</option>
                    <option value="first_order">First order only</option>
                  </select>
                </label>
                {form.customer_scope === "customer_type" && (
                  <label className="text-sm">
                    Group
                    <select
                      className="mt-1 w-full border rounded px-3 py-2 text-sm"
                      value={form.customer_type}
                      onChange={(e) =>
                        setForm({ ...form, customer_type: e.target.value })
                      }
                    >
                      <option value="B2C">B2C</option>
                      <option value="B2B">B2B</option>
                    </select>
                  </label>
                )}
              </div>

              {form.customer_scope === "customer" && (
                <div>
                  <input
                    placeholder="Search customer by name or email"
                    className="w-full border rounded px-3 py-2 text-sm mb-2"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                  />
                  <select
                    className="w-full border rounded px-3 py-2 text-sm"
                    value={form.customer_id}
                    onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
                  >
                    <option value="">Select customer</option>
                    {customerOptions.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name || "Customer"} ({customer.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-sm">
                  Coupon needed
                  <input
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.coupon_code}
                    onChange={(e) => setForm({ ...form, coupon_code: e.target.value })}
                    placeholder="Optional"
                  />
                </label>
                <label className="text-sm">
                  Min order (€)
                  <input
                    type="number"
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.min_order_amount}
                    onChange={(e) =>
                      setForm({ ...form, min_order_amount: e.target.value })
                    }
                  />
                </label>
                <label className="text-sm">
                  Status
                  <select
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="0">Inactive</option>
                    <option value="1">Active</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="text-sm">
                  Starts
                  <input
                    type="datetime-local"
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.starts_at}
                    onChange={(e) => setForm({ ...form, starts_at: e.target.value })}
                  />
                </label>
                <label className="text-sm">
                  Ends
                  <input
                    type="datetime-local"
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.ends_at}
                    onChange={(e) => setForm({ ...form, ends_at: e.target.value })}
                  />
                </label>
              </div>

              {form.rule_type !== "bundle" && (
                <label className="text-sm block">
                  Applies to
                  <select
                    className="mt-1 w-full border rounded px-3 py-2 text-sm"
                    value={form.target_scope}
                    onChange={(e) => setForm({ ...form, target_scope: e.target.value })}
                  >
                    <option value="all">All products</option>
                    <option value="products">Selected products</option>
                    <option value="categories">Selected categories</option>
                  </select>
                </label>
              )}

              {(needsProducts || form.target_scope === "products") && (
                <div>
                  <input
                    placeholder="Search products"
                    className="w-full border rounded px-3 py-2 text-sm mb-2"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                  />
                  <div className="max-h-40 overflow-y-auto border rounded p-2 space-y-1">
                    {productOptions.map((product) => (
                      <label key={product.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={form.product_ids.includes(product.id)}
                          onChange={() => toggleProduct(product)}
                        />
                        {product.name} {product.sku ? `(${product.sku})` : ""}
                      </label>
                    ))}
                  </div>
                  {selectedProducts.length > 0 && (
                    <p className="text-xs text-gray-500 mt-1">
                      Selected: {selectedProducts.map((p) => p.name).join(", ")}
                    </p>
                  )}
                </div>
              )}

              {form.target_scope === "categories" && (
                <div>
                  <input
                    placeholder="Search categories"
                    className="w-full border rounded px-3 py-2 text-sm mb-2"
                    value={categoryQuery}
                    onChange={(e) => setCategoryQuery(e.target.value)}
                  />
                  <div className="max-h-40 overflow-y-auto border rounded p-2 space-y-1">
                    {categoryOptions.map((category) => (
                      <label key={category.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={form.category_ids.includes(category.id)}
                          onChange={() => toggleCategory(category.id)}
                        />
                        {category.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="px-4 py-2 border rounded text-sm"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 text-white rounded text-sm"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
