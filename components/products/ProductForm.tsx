// components/products/ProductForm.tsx

"use client";

import { memo } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import Select from "react-select";
import { Info, LifeBuoy, Figma, PlusCircle, Upload, X } from "react-feather";

import Image from "next/image";
import Link from "next/link";

import { useToast } from "@/components/ui";
import { useRouter } from "next/navigation";

import { useForm, Controller, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { productSchema } from "./FormSections/product.schema";

import TextEditorNew from "@/components/common/texteditor/texteditor";
import LoaderOverlay from "@/components/layout/loader-overlay";

import RHFSelect from "./FormSections/RHFSelect";
import FeaturedImageUpload from "@/components/media/FeaturedImageUpload";
import { productSlug, slugify } from "@/lib/utils/slugify";
import {
  InfoSectionsEditor,
  NutritionEditor,
  cleanInfoSections,
  cleanNutrition,
  toInfoSectionDrafts,
  toNutritionDrafts,
  type InfoSectionDraft,
  type NutritionRowDraft,
} from "./ProductContentEditor";

// const MemoTextEditor = memo(TextEditorNew);

/* ------------------ Types ------------------ */

type FormValues = any;

type Mode = "create" | "edit" | "view";

interface ProductFormProps {
  mode?: Mode;
  productId?: string;
}

type Countries = {
  id: number;
  name: string;
  iso2: string;
};

type Category = {
  id: number;
  name: string;
  slug: string;
};

type Subcategory = {
  id: number;
  category_id: number;
  name: string;
};

type Brand = {
  brand_id: number;
  name: string;
  slug: string;
};

type MediaItem = {
  media_id: number;
  file_name: string;
  file_url: string;
};

type Option = {
  value: number;
  label: string;
};

type TierPrice = {
  min_quantity: number;
  price: number;
};

type AssignedStores = {
  id: string;
  name: string;
  product_id: string;
  price: number;
  assignment_id: string | number;
};

// ------------------ Utils ------------------

import { toCleanImageUrl } from "@/lib/media/toCleanImageUrl";

export function getThumb(url: string, _size = 300) {
  if (!url) return "/assets/img/icons/image.svg";
  return toCleanImageUrl(url);
}

const getCodeFromSlug = (slug?: string) => {
  if (!slug) return "GEN";

  return slug
    .split("-")
    .map((word) => word.slice(0, 2))
    .join("")
    .toUpperCase()
    .slice(0, 6);
};

const Accordion = memo(function Accordion({
  title,
  icon: Icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  icon?: any;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border rounded-md bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between px-4 py-3"
      >
        <div className="flex items-center gap-2 font-medium text-gray-700">
          {Icon && <Icon size={18} />}
          {title}
        </div>
        <span>{open ? "−" : "+"}</span>
      </button>

      {open && <div className="border-t p-4">{children}</div>}
    </div>
  );
});

// ------------------ Component ------------------

export default function ProductFormComponent({
  mode = "create",
  productId,
}: ProductFormProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const slugTouched = useRef(false);

  const [countries, setCountries] = useState<Countries[]>([]);
  const [originCountries, setOriginCountries] = useState<Countries[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [subcategoriesLoaded, setSubcategoriesLoaded] = useState(false);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [saving, setSaving] = useState(false);

  const [b2bPrices, setB2bPrices] = useState<TierPrice[]>([]);
  // Product page info blocks + nutrition table (saved as JSONB)
  const [infoSections, setInfoSections] = useState<InfoSectionDraft[]>([]);
  const [nutritionRows, setNutritionRows] = useState<NutritionRowDraft[]>([]);
  const [selectedMedia, setSelectedMedia] = useState<number[]>([]);
  const [primaryMedia, setPrimaryMedia] = useState<number | null>(null);
  // const [promoCodes, setPromoCodes] = useState<
  //   { id: number; code: string; status: number; discount_type: string; discount_value: number }[]
  // >([]);

  const [assignedStores, setassignedStores] = useState<AssignedStores[]>([]);
  const [unassigningId, setUnassigningId] = useState<string | number | null>(null);
  const [mounted, setMounted] = useState(false);
  // Stores available for assignment (create / edit)
  const [allStores, setAllStores] = useState<{ id: string; name: string }[]>([]);
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);

  // ---------------- RHF ----------------

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: "",
      slug: "",
      sku: "",
      item_code: "",
      category_id: null,
      subcategory_id: null,
      brand_id: null,
      country_ids: [],
      country_id: null,
      description: "",
      health_benefits: "",
      base_price: 0,
      sale_price: 0,
      purchase_price: 0,
      customer_type: "B2C",
      quantity: undefined,
      discount_type: null,
      discount_value: 0,
      promo_code: null,
      weight: "",
      status: 1,
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "b2b_prices",
  });

  const formatFileName = (name: string) => {
    let cleaned = name.split("-").slice(1).join("-");
    if (!cleaned) cleaned = name;
    cleaned = cleaned.replace(/_/g, " ");
    return cleaned.length > 30 ? cleaned.slice(0, 30) + "..." : cleaned;
  };

  /* ---------------- Watchers ---------------- */

  const name = watch("name");
  const weight = watch("weight");
  const categoryId = watch("category_id");

  // const base_price = watch("base_price") || 0;
  // const discountType = watch("discount_type");
  // const discountValue = watch("discount_value") || 0;
  // const promoDiscount = watch("promo_discount") || 0;

  const basePrice = useWatch({ control, name: "base_price" }) || 0;
  const discountType = useWatch({ control, name: "discount_type" });
  const discountValue = useWatch({ control, name: "discount_value" }) || 0;

  useEffect(() => {
    if (!name || slugTouched.current) return;
    setValue("slug", productSlug(name, weight));
  }, [name, weight, setValue]);

  useEffect(() => {
    if (!categoryId) {
      setValue("subcategory_id", null);
      return;
    }

    // Wait for the subcategory list to actually arrive before judging validity —
    // otherwise this races the edit-mode product load (which sets category_id and
    // subcategory_id together) and wipes a legitimate subcategory_id because the
    // list to check it against hasn't loaded yet.
    if (!subcategoriesLoaded) return;

    const validSubcategories = subcategories.filter(
      (s) => s.category_id === categoryId,
    );

    const currentSub = watch("subcategory_id");

    const exists = validSubcategories.some((s) => s.id === currentSub);

    if (!exists) {
      setValue("subcategory_id", null);
    }
  }, [categoryId, subcategories, subcategoriesLoaded]);

  useEffect(() => {
    if (!discountType) {
      setValue("discount_value", null);
    }
  }, [discountType]);

  useEffect(() => {
    if (!primaryMedia && selectedMedia.length > 0) {
      setPrimaryMedia(selectedMedia[0]);
    }
  }, [selectedMedia, primaryMedia]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // ------------------ Fetch Data ------------------

  useEffect(() => {
    fetch("/api/category?active=true")
      .then((r) => r.json())
      .then((d) => {
        const items: Category[] = d.items || [];
        setCategories((prev) => {
          const extras = prev.filter(
            (p) => !items.some((i) => String(i.id) === String(p.id)),
          );
          return [...items, ...extras];
        });
      });
    fetch("/api/subcategory?active=true")
      .then((r) => r.json())
      .then((d) => {
        const items: Subcategory[] = d.items || [];
        setSubcategories((prev) => {
          const extras = prev.filter(
            (p) => !items.some((i) => String(i.id) === String(p.id)),
          );
          return [...items, ...extras];
        });
        setSubcategoriesLoaded(true);
      });
    fetch("/api/brand?active=true")
      .then((r) => r.json())
      .then((d) => {
        const items: Brand[] = d.items || [];
        setBrands((prev) => {
          const extras = prev.filter(
            (p) =>
              !items.some((i) => String(i.brand_id) === String(p.brand_id)),
          );
          return [...items, ...extras];
        });
      });
    fetch("/api/countries?shippable=true")
      .then((r) => r.json())
      .then(setCountries);
    fetch("/api/countries")
      .then((r) => r.json())
      .then(setOriginCountries);
    fetch("/api/stores")
      .then((r) => r.json())
      .then((rows) => setAllStores(Array.isArray(rows) ? rows : []))
      .catch(() => setAllStores([]));
    // fetch("/api/products/promos")
    //   .then((r) => r.json())
    //   .then((d) => setPromoCodes(d.items || []))
    //   .catch(() => setPromoCodes([]));
  }, []);

  // const [page, setPage] = useState(1);
  // const [totalPages, setTotalPages] = useState(1);
  // const limit = 12;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 12;

  // Debounce the input by 400ms to stop heavy re-fetching while a user types out words
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1); // Drop back to page 1 whenever search values actually change
    }, 400);

    return () => clearTimeout(handler);
  }, [search]);

  useEffect(() => {
    let cancelled = false;

    const loadMedia = async () => {
      try {
        const includeIdsQuery =
          page === 1 && selectedMedia.length > 0
            ? `&includeIds=${selectedMedia.join(",")}`
            : "";

        const r = await fetch(
          `/api/media?page=${page}&limit=${limit}&search=${encodeURIComponent(debouncedSearch)}${includeIdsQuery}`,
        );
        const d = await r.json();
        const mediaArray = d.media || d.items || d.data || d;
        const fetchedMedia: MediaItem[] = Array.isArray(mediaArray)
          ? mediaArray
          : [];

        if (d.pagination) {
          setTotalPages(d.pagination.totalPages || 1);
        }

        const selectedInPayload = fetchedMedia.filter((item) =>
          selectedMedia.includes(item.media_id),
        );
        const unselectedInPayload = fetchedMedia.filter(
          (item) => !selectedMedia.includes(item.media_id),
        );

        const orderedMedia = [...selectedInPayload, ...unselectedInPayload];

        if (!cancelled) setMedia(orderedMedia);
      } catch (err) {
        console.error("Error setting media state grid array:", err);
      }
    };

    loadMedia();
    return () => {
      cancelled = true;
    };
  }, [page, selectedMedia, debouncedSearch]);

  // ---------------- Options ----------------

  const toNumber = (val: any) => {
    const n = Number(val);
    return Number.isNaN(n) ? null : n;
  };

  const categoryOptions = useMemo(
    () =>
      categories.map((c) => ({
        value: c.id,
        label: c.name,
        slug: c.slug,
      })),
    [categories],
  );

  const subcategoryOptions = useMemo(() => {
    if (!categoryId) return [];

    return subcategories
      .filter((s) => s.category_id === categoryId) // ✅ string compare
      .map((s) => ({
        value: s.id,
        label: s.name,
      }));
  }, [subcategories, categoryId]);

  const brandOptions = useMemo(
    () =>
      brands.map((b) => ({
        value: b.brand_id,
        label: b.name,
        slug: b.slug,
      })),
    [brands],
  );

  const countryOptions = useMemo(
    () =>
      countries.map((c) => ({
        value: Number(c.id),
        label: c.name,
      })),
    [countries],
  );

  const originCountryOptions = useMemo(
    () =>
      originCountries.map((c) => ({
        value: Number(c.id),
        label: c.name,
      })),
    [originCountries],
  );

  // const watchedPromoCode = watch("promo_code");

  // const promoCodeOptions = useMemo(() => {
  //   const isPercent = (type: string) =>
  //     type === "PERCENT" || type === "percentage";

  //   const active = promoCodes
  //     .filter((p) => Number(p.status) === 1)
  //     .map((p) => {
  //       const discountLabel = isPercent(p.discount_type)
  //         ? `${p.discount_value}% Off`
  //         : `€${Number(p.discount_value).toLocaleString()} Flat`;
  //       return {
  //         value: p.code,
  //         label: `${p.code} — ${discountLabel}`,
  //       };
  //     });

  //   // Keep a saved/inactive code visible on edit if it's no longer in the active list
  //   if (
  //     watchedPromoCode &&
  //     !active.some((o) => o.value === watchedPromoCode)
  //   ) {
  //     active.unshift({
  //       value: watchedPromoCode,
  //       label: watchedPromoCode,
  //     });
  //   }

  //   return active;
  // }, [promoCodes, watchedPromoCode]);

  const [accordionOpen, setAccordionOpen] = useState(true);
  const [pricingOpen, setPricingOpen] = useState(true);
  const [storesOpen, setStoresOpen] = useState(true);
  const [imagesOpen, setImagesOpen] = useState(true);
  const [contentOpen, setContentOpen] = useState(true);

  // ---------------- Discount ----------------

  const salePrice = useMemo(() => {
    let final = Number(basePrice);

    if (discountType === "percentage") {
      final = final - (final * Number(discountValue)) / 100;
    } else if (discountType === "fixed") {
      final = final - Number(discountValue);
    }

    // Ensure price doesn't dip below zero, round to 2 decimal places for financial data
    const calculatedValue = final > 0 ? Math.round(final * 100) / 100 : 0;
    return calculatedValue;
  }, [basePrice, discountType, discountValue]);

  useEffect(() => {
    setValue("sale_price", salePrice, {
      shouldValidate: true,
      shouldDirty: true,
    });
  }, [salePrice, setValue]);

  // ------------------------------------
  //   Submit
  // ------------------------------------

  const onSubmit = async (data: FormValues) => {
    console.log("onSubmit === ");

    if (selectedMedia.length === 0) {
      showToast("error", "Select at least one image");
      return;
    }

    try {
      setSaving(true);

      const cleanNaN = (obj: any) => {
        Object.keys(obj).forEach((key) => {
          if (Number.isNaN(obj[key])) {
            obj[key] = null;
          }
        });
        return obj;
      };

      const originCountry = originCountryOptions.find(
        (c) => c.value === Number(data.country_id),
      );

      const payload = cleanNaN({
        ...data,
        sku: mode === "create" && !data.sku ? undefined : data.sku,
        item_code: mode === "create" && !data.item_code ? undefined : data.item_code,
        weight: String(data.weight ?? "").trim() || undefined,
        country_id: data.country_id ?? null,
        country_of_origin: originCountry?.label ?? null,
        b2b_prices: b2bPrices,
        store_ids: selectedStoreIds,
        info_sections: cleanInfoSections(infoSections),
        nutrition: cleanNutrition(nutritionRows),
      });

      const url =
        mode === "edit" ? `/api/products/${productId}` : `/api/products`;

      const method = mode === "edit" ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await res.json();

      if (!res.ok) {
        if (result?.field === "sku" || result?.field === "item_code") {
          setError(result.field, { type: "server", message: result.error });
        }
        throw new Error(result?.error || result?.detail || "Failed to save product");
      }

      // const product = await res.json();

      const imgRes = await fetch(`/api/products/${result.id}/images`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaIds: selectedMedia,
          primaryMediaId: primaryMedia,
        }),
      });

      if (!imgRes.ok) {
        const err = await imgRes.json();
        throw new Error(err?.detail || err?.error);
      }

      showToast("success", "Saved successfully");
      router.push("/products");
    } catch (err: any) {
      showToast("error", err?.message || "Failed");
    } finally {
      setSaving(false);
    }
  };

  /* const mediaGrid = useMemo(() => {
    // 1. Fallback to an empty array if media is undefined or null
    const safeMedia = Array.isArray(media) ? media : [];

    console.log("safeMedia === ", safeMedia);

    // If in view mode, only show selected media
    const itemsToRender =
      mode === "view"
        ? safeMedia.filter((item) => selectedMedia.includes(item.media_id))
        : safeMedia;

    // 2. Add an optional chaining check or rely on the safe fallback array
    return itemsToRender?.map((item) => {
      const displayName = formatFileName(item.file_name);
      const isSelected = selectedMedia.includes(item.media_id);
      const isPrimary = primaryMedia === item.media_id;

      return (
        <div
          key={item.media_id}
          onClick={() => {
            if (mode === "edit" || mode === "create") {
              setSelectedMedia((prev) =>
                isSelected
                  ? prev.filter((id) => id !== item.media_id)
                  : [...prev, item.media_id],
              );
              if (!primaryMedia) setPrimaryMedia(item.media_id);
            }
          }}
          className={`relative cursor-pointer rounded border bg-white p-1 transition ${
            isSelected ? "ring-2 ring-blue-500" : "hover:shadow-md"
          }`}
        >
          <Image
            src={getThumb(item.file_url, 200)}
            alt={item.file_name}
            width={200}
            height={200}
            className="rounded object-cover"
          />

       
          <p className="mt-2 text-xs font-medium text-gray-700 truncate px-0.5">
            {displayName}
          </p>

          {isPrimary && (
            <span className="absolute left-1 top-1 rounded bg-blue-600 px-2 py-0.5 text-xs text-white">
              Primary
            </span>
          )}

          {isSelected && (mode === "edit" || mode === "create") && (
            <div className="absolute inset-0 rounded bg-blue-500/10" />
          )}
        </div>
      );
    });
  }, [media, selectedMedia, primaryMedia, mode]); */

  const mediaGrid = useMemo(() => {
    const safeMedia = Array.isArray(media) ? media : [];

    const itemsToRender =
      mode === "view"
        ? safeMedia.filter((item) => selectedMedia.includes(item.media_id))
        : safeMedia;

    return itemsToRender?.map((item) => {
      const displayName = formatFileName(item.file_name);
      const isSelected = selectedMedia.includes(item.media_id);
      const isPrimary = primaryMedia === item.media_id;

      // Extracted helper function for toggling selections
      const handleToggleSelection = () => {
        if (mode === "view") return;

        setSelectedMedia((prev) => {
          const isCurrentlySelected = prev.includes(item.media_id);
          if (isCurrentlySelected) {
            const updated = prev.filter((id) => id !== item.media_id);
            // Edge Case Management: If we just deleted the primary image, shift the crown to the next item
            if (primaryMedia === item.media_id) {
              setPrimaryMedia(updated.length > 0 ? updated[0] : null);
            }
            return updated;
          } else {
            if (!primaryMedia) setPrimaryMedia(item.media_id);
            return [...prev, item.media_id];
          }
        });
      };

      return (
        <div
          key={item.media_id}
          onClick={handleToggleSelection}
          className={`group relative cursor-pointer rounded border bg-white p-1 transition ${
            isSelected ? "ring-2 ring-blue-500" : "hover:shadow-md"
          }`}
        >
          <Image
            src={getThumb(item.file_url, 200)}
            alt={item.file_name}
            width={200}
            height={200}
            unoptimized
            className="rounded object-cover w-full h-[200px]"
          />

          {/* ❌ FLOATING REMOVE/DESELECT BUTTON */}
          {isSelected && (mode === "edit" || mode === "create") && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation(); // Prevents triggering container's onClick twice
                handleToggleSelection();
              }}
              className="absolute top-1 right-1 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow hover:bg-red-700 transition-colors opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
              title="Remove image from product"
            >
              <X size={14} />
            </button>
          )}

          {/* Metadata labels row */}
          <p className="mt-2 text-xs font-medium text-gray-700 truncate px-0.5">
            {displayName}
          </p>

          {isPrimary && (
            <span className="absolute left-1 top-1 rounded bg-blue-600 px-2 py-0.5 text-xs text-white">
              Primary
            </span>
          )}

          {isSelected && (mode === "edit" || mode === "create") && (
            <div className="absolute inset-0 rounded bg-blue-500/10 pointer-events-none" />
          )}
        </div>
      );
    });
  }, [media, selectedMedia, primaryMedia, mode]);

  const safeNumber = (val: any) => {
    const n = Number(val);
    return Number.isNaN(n) ? null : n;
  };

  const handleUnassignStore = async (assignmentId: string | number) => {
    if (mode === "view") return;
    if (!confirm("Remove this product from this store?")) return;

    try {
      setUnassigningId(assignmentId);
      const res = await fetch(`/api/store-assignments?id=${assignmentId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to unassign store");
      }
      setassignedStores((prev) =>
        prev.filter((s) => String(s.assignment_id) !== String(assignmentId)),
      );
      showToast("success", "Product removed from store");
    } catch (err: any) {
      showToast("error", err?.message || "Failed to unassign store");
    } finally {
      setUnassigningId(null);
    }
  };

  useEffect(() => {
    if (!productId || mode === "create") return;

    const fetchProduct = async () => {
      try {
        const res = await fetch(`/api/products/${productId}`);
        const data = await res.json();

        setValue("category_id", data.category_id || null);
        setValue("subcategory_id", data.subcategory_id || null);
        setValue("brand_id", data.brand_id || null);

        // Keep currently assigned inactive catalog items visible when editing
        if (data.category_id) {
          try {
            const item = await fetch(
              `/api/category?id=${data.category_id}`,
            ).then((r) => r.json());
            if (item?.id) {
              setCategories((current) =>
                current.some((c) => String(c.id) === String(item.id))
                  ? current
                  : [...current, item],
              );
            }
          } catch {
            /* ignore */
          }
        }
        if (data.subcategory_id) {
          try {
            const item = await fetch(
              `/api/subcategory?id=${data.subcategory_id}`,
            ).then((r) => r.json());
            if (item?.id) {
              setSubcategories((current) =>
                current.some((s) => String(s.id) === String(item.id))
                  ? current
                  : [...current, item],
              );
            }
          } catch {
            /* ignore */
          }
        }
        if (data.brand_id) {
          try {
            const item = await fetch(`/api/brand?id=${data.brand_id}`).then(
              (r) => r.json(),
            );
            if (item?.brand_id) {
              setBrands((current) =>
                current.some(
                  (b) => String(b.brand_id) === String(item.brand_id),
                )
                  ? current
                  : [...current, item],
              );
            }
          } catch {
            /* ignore */
          }
        }

        setValue("discount_type", data.discount_type || null);
        setValue("discount_value", data.discount_value || null);
        setValue("description", data.description || "");
        setValue("health_benefits", data.health_benefits || "");
        setInfoSections(toInfoSectionDrafts(data.info_sections));
        setNutritionRows(toNutritionDrafts(data.nutrition));

        setValue(
          "country_ids",
          Array.isArray(data.country_ids)
            ? data.country_ids
                .map((id: any) => safeNumber(id))
                .filter((v: any) => v !== null)
            : [],
        );
        setValue("country_id", safeNumber(data.country_id));


        setValue("name", data.name || "");
        setValue("slug", data.slug || "");
        setValue("sku", data.sku || "");
        setValue("item_code", data.item_code || "");
        setValue("weight", data.weight ? String(data.weight) : "");
        setValue("base_price", safeNumber(data.base_price) ?? 0);
        setValue("purchase_price", safeNumber(data.purchase_price) ?? 0);
        setValue("quantity", safeNumber(data.quantity) ?? 0);
        setValue("status", Number(data.status) === 0 ? 0 : 1);
        setValue("promo_code", data.promo_code || null);

        // console.log("data.images === ", data.images);

        setSelectedMedia(
          data.images
            ?.map((i: any) => Number(i.url))
            .filter((v: number) => !Number.isNaN(v)) || [],
        );

        setassignedStores(data.assignedStores || []);

        console.log("setassignedStores ==== ", data.assignedStores);

        // setPrimaryMedia(data.primary_media_id || null);
        const primary = data.images?.find((i: any) => i.is_primary);
        setPrimaryMedia(primary ? Number(primary.url) : null);
      } catch {
        showToast("error", "Failed to load product");
      }
    };

    fetchProduct();
  }, [productId, mode]);

  const isView = mode === "view";

  return (
    <div className="page-wrapper p-4 mb-10">
      <div className="content max-w-6xl mx-auto">
        <div className="flex flex-wrap justify-between items-center mb-6">
          <div>
            <h4 className="text-2xl font-semibold">
              {mode === "edit" || mode === "view" ? "Update/View" : "Create"}{" "}
              Product
            </h4>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)}>
          <div className="border rounded shadow-sm">
            <Accordion
              title="Product Information"
              icon={Info}
              open={accordionOpen}
              onToggle={() => setAccordionOpen(!accordionOpen)}
            >
              <div className="p-4 border-t space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block mb-1 font-medium">
                      Product Name <span className="text-red-500">*</span>
                    </label>

                    <input
                      {...register("name")}
                      disabled={isView}
                      placeholder="Name"
                      className="w-full border rounded p-2 focus:outline-none focus:ring focus:ring-blue-200"
                    />
                    {errors.name && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.name.message as string}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">
                      Slug <span className="text-red-500">*</span>
                    </label>

                    <input
                      {...register("slug")}
                      onChange={(e) => {
                        slugTouched.current = true;
                        setValue("slug", slugify(e.target.value));
                      }}
                      disabled={isView}
                      className="w-full border rounded p-2 focus:outline-none focus:ring focus:ring-blue-200"
                    />

                    {errors.slug && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.slug.message as string}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="relative">
                    <label className="block mb-1 font-medium">
                      SKU{" "}
                      {mode === "create" && (
                        <span className="text-xs font-normal text-gray-500">
                          (optional — auto SKU00001, SKU00002…)
                        </span>
                      )}
                    </label>
                    <input
                      {...register("sku")}
                      readOnly={mode !== "create"}
                      placeholder={mode === "create" ? "Leave blank to auto-assign" : undefined}
                      className="w-full border rounded p-2 focus:outline-none focus:ring focus:ring-blue-200"
                    />

                    {errors.sku && (
                      <p className="text-red-600 text-sm">
                        {errors.sku.message as string}
                      </p>
                    )}
                  </div>

                  <div className="relative">
                    <label className="block mb-1 font-medium">
                      Item Code{" "}
                      {mode === "create" && (
                        <span className="text-xs font-normal text-gray-500">
                          (optional — auto ITM00001, ITM00002…)
                        </span>
                      )}
                    </label>
                    <input
                      {...register("item_code")}
                      readOnly={mode !== "create"}
                      placeholder={mode === "create" ? "Leave blank to auto-assign" : undefined}
                      className="w-full border rounded p-2 focus:outline-none focus:ring focus:ring-blue-200"
                    />

                    {errors.item_code && (
                      <p className="text-red-600 text-sm">
                        {errors.item_code.message as string}
                      </p>
                    )}
                  </div>

                  <div className="relative">
                    <label className="block mb-1 font-medium">
                      Weight{" "}
                      <span className="text-xs font-normal text-gray-500">(optional)</span>
                    </label>
                    <input
                      {...register("weight")}
                      disabled={isView}
                      placeholder="e.g. 500 g, 1 kg"
                      className="w-full border rounded p-2 focus:outline-none focus:ring focus:ring-blue-200"
                    />

                    {errors.weight && (
                      <p className="text-red-600 text-sm">
                        {errors.weight.message as string}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-medium">
                        Category <span className="text-red-500">*</span>
                      </label>
                    </div>

                    <RHFSelect
                      name="category_id"
                      control={control}
                      options={categoryOptions}
                      placeholder="Select Category"
                      isDisabled={isView}
                    />

                    {errors.category_id && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.category_id.message as string}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">
                      Sub Category <span className="text-red-500">*</span>
                    </label>

                    <RHFSelect
                      name="subcategory_id"
                      control={control}
                      options={subcategoryOptions}
                      placeholder="Select Subcategory"
                      isDisabled={!categoryId || isView}
                    />
                    {errors.subcategory_id && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.subcategory_id.message as string}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block mb-1 font-medium">
                      Brand <span className="text-red-500">*</span>
                    </label>

                    <RHFSelect
                      name="brand_id"
                      control={control}
                      options={brandOptions}
                      placeholder="Select Brand"
                      isDisabled={isView}
                    />
                    {errors.brand_id && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.brand_id.message as string}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block mb-1 font-medium">
                      Country of Origin
                    </label>
                    <RHFSelect
                      name="country_id"
                      control={control}
                      options={originCountryOptions}
                      placeholder="Select Country of Origin"
                      isDisabled={isView}
                    />
                  </div>

                  <div>
                    <label className="block mb-1 font-medium">Status</label>
                    <select
                      {...register("status", { valueAsNumber: true })}
                      disabled={isView}
                      className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring focus:ring-blue-200 disabled:bg-gray-50 disabled:cursor-not-allowed"
                    >
                      <option value={1}>Active</option>
                      <option value={0}>Inactive</option>
                    </select>
                    {errors.status && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.status.message as string}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 mt-4">
                  <div>
                    <label className="block mb-1 font-medium">
                      Available in Countries{" "}
                      <span className="text-gray-400 font-normal">
                        (optional)
                      </span>
                    </label>
                    {/* Country availability is driven by which stores stock the
                        product, not the product itself, so this field is not
                        required (ticket 158). Kept for a possible future use. */}
                    <RHFSelect
                      name="country_ids"
                      control={control}
                      options={countryOptions}
                      isMulti
                      isDisabled={isView}
                    />
                  </div>
                </div>

                <div>
                  <label className="block mb-1 font-medium">Description</label>

                  <Controller
                    control={control}
                    name="description"
                    render={({ field }) => (
                      <TextEditorNew
                        value={field.value}
                        onChange={field.onChange}
                      />
                    )}
                    disabled={isView}
                  />

                  <p className="text-gray-500 text-sm mt-1">Maximum 60 Words</p>
                </div>

                <div>
                  <label className="block mb-1 font-medium">
                    Health Benefits
                  </label>

                  <Controller
                    control={control}
                    name="health_benefits"
                    render={({ field }) => (
                      <TextEditorNew
                        value={field.value}
                        onChange={field.onChange}
                      />
                    )}
                    disabled={isView}
                  />
                </div>
              </div>
            </Accordion>

            <Accordion
              title="Product Page Sections & Nutrition"
              icon={Info}
              open={contentOpen}
              onToggle={() => setContentOpen(!contentOpen)}
            >
              <div className="p-4 space-y-6">
                <div>
                  <h5 className="font-medium mb-1">Additional product information</h5>
                  <p className="text-sm text-gray-500 mb-3">
                    Extra blocks shown under the description on the product page
                    (max 5 — stored as field1–field5 label/value).
                  </p>
                  <InfoSectionsEditor
                    value={infoSections}
                    onChange={setInfoSections}
                    disabled={isView}
                  />
                </div>

                <div className="border-t pt-4">
                  <h5 className="font-medium mb-1">Nutritional Value</h5>
                  <p className="text-sm text-gray-500 mb-3">
                    Rows for the nutrition table. Tick &quot;Indented&quot; for sub-rows
                    like &quot;of which sugars&quot;.
                  </p>
                  <NutritionEditor
                    value={nutritionRows}
                    onChange={setNutritionRows}
                    disabled={isView}
                  />
                </div>
              </div>
            </Accordion>

            <Accordion
              title="Pricing & Stocks"
              icon={LifeBuoy}
              open={pricingOpen}
              onToggle={() => setPricingOpen(!pricingOpen)}
            >
              <div className="p-4 space-y-6">
                {/* 🌟 Row 1: Customer Type Segment Selector & Pricing/Stock */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 border-b pb-4">
                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Target Customer Classification{" "}
                      <span className="text-red-500">*</span>
                    </label>
                    <RHFSelect
                      name="customer_type"
                      control={control}
                      options={[
                        { value: "B2C", label: "Business-to-Consumer (B2C)" },
                        { value: "B2B", label: "Business-to-Business (B2B)" },
                      ]}
                      isDisabled={isView}
                    />
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Base Price (Excl. Tax){" "}
                      <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-medium text-gray-500">
                        €
                      </span>
                      <input
                        type="number"
                        {...register("base_price", { valueAsNumber: true })}
                        placeholder="0.00"
                        min={0}
                        step="0.01"
                        disabled={isView}
                        className="w-full rounded border border-gray-300 py-2 pl-7 pr-3 text-sm focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    {errors.base_price && (
                      <p className="text-red-600 text-xs mt-1">
                        {errors.base_price.message as string}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Purchase Price (Cost)
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-medium text-gray-500">
                        €
                      </span>
                      <input
                        type="number"
                        {...register("purchase_price", { valueAsNumber: true })}
                        placeholder="0.00"
                        min={0}
                        step="0.01"
                        disabled={isView || mode === "edit"}
                        className="w-full rounded border border-gray-300 py-2 pl-7 pr-3 text-sm focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Quantity
                    </label>
                    <input
                      type="number"
                      {...register("quantity", { valueAsNumber: true })}
                      placeholder="Defaults to 99999"
                      min={1}
                      step="1"
                      disabled={isView}
                      className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
                    />
                    {errors.quantity && (
                      <p className="text-red-600 text-xs mt-1">
                        {errors.quantity.message as string}
                      </p>
                    )}
                  </div>
                </div>

                {/* 🌟 Row 2: Standard Base Discounts & Dynamic Calculations */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Standard Discount Type
                    </label>
                    <RHFSelect
                      name="discount_type"
                      control={control}
                      options={[
                        { value: "percentage", label: "Percentage (%)" },
                        { value: "fixed", label: "Fixed Amount" },
                      ]}
                      isDisabled={isView}
                      isClearable
                    />
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Standard Discount Value
                    </label>
                    <input
                      type="number"
                      {...register("discount_value", { valueAsNumber: true })}
                      className="w-full rounded border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
                      placeholder={
                        discountType
                          ? "0.00"
                          : "Select discount type first"
                      }
                      min={0}
                      disabled={isView || !discountType}
                    />
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Calculated Sale Price (Display Preview)
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-medium text-gray-500">
                        €
                      </span>
                      <input
                        type="number"
                        {...register("sale_price", { valueAsNumber: true })}
                        placeholder="0.00"
                        step="0.01"
                        disabled={isView}
                        className="w-full rounded border border-gray-300 bg-gray-50 py-2 pl-7 pr-3 text-sm font-semibold"
                      />
                    </div>
                  </div>
                </div>

                {/* 🌟 Row 3: Checkout Promotion Code Link Module
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-4">
                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Promo Code
                    </label>
                    <RHFSelect
                      name="promo_code"
                      control={control}
                      options={promoCodeOptions}
                      placeholder="Select promo code"
                      isDisabled={isView}
                      isClearable
                    />
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium text-gray-700">
                      Promo Code Deductible Value
                    </label>
                    <input
                      type="number"
                      {...register("promo_discount", { valueAsNumber: true })}
                      placeholder="0.00"
                      disabled={isView}
                      className="w-full rounded border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                */}

                {/* 🌟 Section 4: Conditional Render - B2B Tier Configurations Grid */}
                {watch("customer_type") === "B2B" && (
                  <div className="border-t pt-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-gray-800">
                        B2B Wholesaler Volume Pricing Tiers
                      </h3>
                      <button
                        type="button"
                        className="px-3 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700 transition flex items-center gap-1"
                        onClick={() => append({ min_quantity: 1, price: 0 })}
                      >
                        + Add Price Tier
                      </button>
                    </div>

                    {fields.length === 0 ? (
                      <p className="text-xs text-gray-400 italic">
                        No wholesale pricing brackets assigned yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full border text-sm">
                          <thead>
                            <tr className="bg-gray-50 text-gray-600 font-medium">
                              <th className="p-2 text-left border-b">
                                Minimum Order Quantity
                              </th>
                              <th className="p-2 text-left border-b">
                                Target Base Bracket Unit Price
                              </th>
                              <th className="p-2 text-center border-b w-20">
                                Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {fields.map((tier, index) => (
                              <tr
                                key={tier.id}
                                className="border-b hover:bg-gray-50/50"
                              >
                                <td className="p-2">
                                  <input
                                    type="number"
                                    {...register(
                                      `b2b_prices.${index}.min_quantity`,
                                      { valueAsNumber: true },
                                    )}
                                    disabled={isView}
                                    className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    step="0.01"
                                    {...register(`b2b_prices.${index}.price`, {
                                      valueAsNumber: true,
                                    })}
                                    disabled={isView}
                                    className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
                                  />
                                </td>
                                <td className="p-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => remove(index)}
                                    className="text-red-500 hover:text-red-700 text-xs font-medium"
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Accordion>

            {/* <Accordion
              title="Pricing & Stocks"
              icon={LifeBuoy}
              open={pricingOpen}
              onToggle={() => setPricingOpen(!pricingOpen)}
            >
              <div className="p-4 border-t space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block mb-1 text-sm font-medium">
                      Base Price (Excl. Tax){" "}
                      <span className="text-red-500">*</span>
                    </label>

                    <input
                      type="number"
                      {...register("base_price", { valueAsNumber: true })}
                      placeholder="0.00"
                      min={0}
                      step="0.01"
                      disabled={isView}
                      className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
                    />
                    {errors.base_price && (
                      <p className="text-red-600 text-sm">
                        {errors.base_price.message as string}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="font-medium mb-3">B2B Tier Pricing</h3>

                  <table className="w-full border">
                    <thead>
                      <tr className="bg-gray-100">
                        <th className="p-2 text-left">Min Quantity</th>
                        <th className="p-2 text-left">Price</th>
                        <th className="p-2"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {fields.map((tier, index) => (
                        <tr key={index} className="border-t">
                          <td className="p-2">
                            <input
                              {...register(`b2b_prices.${index}.min_quantity`, {
                                valueAsNumber: true,
                              })}
                              disabled={isView}
                              className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              {...register(`b2b_prices.${index}.price`, {
                                valueAsNumber: true,
                              })}
                              disabled={isView}
                              className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500"
                            />
                          </td>
                          <td className="p-2">
                            <button
                              type="button"
                              onClick={() => remove(index)}
                              className="text-red-600"
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <button
                    type="button"
                    className="mt-3 px-4 py-2 bg-gray-200 rounded"
                    onClick={() => append({ min_quantity: 1, price: 0 })}
                  >
                    Add Tier
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block mb-1 text-sm font-medium">
                      Discount Type
                    </label>
                    <RHFSelect
                      name="discount_type"
                      control={control}
                      options={[
                        { value: "percentage", label: "Percentage (%)" },
                        { value: "fixed", label: "Fixed Amount" },
                      ]}
                      isDisabled={isView}
                    />

                    {errors.discount_type && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.discount_type.message as string}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block mb-1 text-sm font-medium">
                      Discount Value
                    </label>

                    <input
                      type="number"
                      {...register("discount_value")}
                      className="w-full rounded border px-3 py-2 text-sm"
                      placeholder="0.00"
                      min={0}
                      disabled={isView}
                    />
                    {errors.discount_value && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.discount_value.message as string}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block mb-1 text-sm font-medium">
                      Promo Code
                    </label>

                    <input
                      type="text"
                      {...register("promo_code")}
                      placeholder="e.g. SAVE10"
                      className="w-full rounded border px-3 py-2 text-sm"
                      disabled
                      // disabled={isView}
                    />
                    {errors.promo_code && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.promo_code.message as string}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block mb-1 text-sm font-medium">
                      Promo Discount
                    </label>

                    <input
                      type="number"
                      {...register("promo_discount")} // , { valueAsNumber: true }
                      placeholder="0.00"
                      className="w-full rounded border px-3 py-2 text-sm"
                      disabled={isView}
                    />
                    {errors.promo_discount && (
                      <p className="text-sm text-red-600 mt-1">
                        {errors.promo_discount.message as string}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm mb-1">
                      Final Sale Price
                    </label>

                    <input
                      value={salePrice.toFixed(2)}
                      readOnly
                      className="w-full rounded border px-3 py-2 text-sm bg-gray-100"
                      disabled={isView}
                    />
                  </div>
                </div>
              </div>
            </Accordion> */}
            <Accordion
              title="Images"
              icon={Figma}
              open={imagesOpen}
              onToggle={() => setImagesOpen(!imagesOpen)}
            >
              {mode !== "view" && (
                <div className="mb-5 space-y-3">
                  <div>
                    <p className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                      Upload New Image
                    </p>
                    <div className="rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/60 p-5">
                      <div className="mb-3 flex flex-col items-center gap-2 text-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-orange-100 text-orange-600">
                          <Upload size={24} />
                        </div>
                        <p className="text-sm font-semibold text-gray-800">
                          Upload product image
                        </p>
                        <p className="text-xs text-gray-500">
                          Use the button below to choose an image
                        </p>
                      </div>
                      <div className="flex justify-center">
                        <FeaturedImageUpload
                          onUpload={(mediaId, url) => {
                            setMedia((prev) => {
                              if (
                                prev.some((item) => item.media_id === mediaId)
                              ) {
                                return prev;
                              }
                              return [
                                {
                                  media_id: mediaId,
                                  file_name: url.split("/").pop() || "image",
                                  file_url: url,
                                },
                                ...prev,
                              ];
                            });
                            setSelectedMedia((prev) =>
                              prev.includes(mediaId)
                                ? prev
                                : [...prev, mediaId],
                            );
                            setPrimaryMedia((prev) => prev ?? mediaId);
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 🔍 SEARCH FIELD */}
                  <div className="max-w-md">
                    <label
                      htmlFor="image-search"
                      className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5"
                    >
                      Or Search Gallery By Name
                    </label>
                    <div className="relative rounded-md shadow-sm">
                      <input
                        id="image-search"
                        type="text"
                        placeholder="Type image name..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full pl-3 pr-10 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
                      />
                      {search && (
                        <button
                          type="button"
                          onClick={() => setSearch("")}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 transition-colors"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 🖼️ IMAGE GRID */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {media.length > 0 ? (
                  mediaGrid
                ) : (
                  <div className="col-span-full py-8 text-center text-sm text-gray-400 border border-dashed border-gray-200 rounded">
                    No images found matching "{search}"
                  </div>
                )}
              </div>

              {/* 🚀 PAGINATION FOOTER CONTROL PANEL */}
              {mode !== "view" && totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-gray-100 mt-6 pt-4 text-sm">
                  <span className="text-gray-500">
                    Page <strong>{page}</strong> of{" "}
                    <strong>{totalPages}</strong>
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page === 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 border border-gray-200 rounded text-gray-700 font-medium bg-white hover:bg-gray-50 disabled:opacity-50 transition"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page === totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      className="px-3 py-1.5 border border-gray-200 rounded text-gray-700 font-medium bg-white hover:bg-gray-50 disabled:opacity-50 transition"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

              {selectedMedia.length === 0 && (
                <p className="mt-4 text-sm text-gray-500">
                  Select at least one image for this product.
                </p>
              )}

              {/* <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                
                {mediaGrid}
              </div>

             
              {mode !== "view" && totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-gray-100 mt-6 pt-4 text-sm">
                  <span className="text-gray-500">
                    Page <strong>{page}</strong> of{" "}
                    <strong>{totalPages}</strong>
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page === 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 border border-gray-200 rounded text-gray-700 font-medium bg-white hover:bg-gray-50 disabled:opacity-50 transition"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page === totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      className="px-3 py-1.5 border border-gray-200 rounded text-gray-700 font-medium bg-white hover:bg-gray-50 disabled:opacity-50 transition"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

              {selectedMedia.length === 0 && (
                <p className="mt-4 text-sm text-gray-500">
                  Select at least one image for this product.
                </p>
              )} */}
            </Accordion>

            <Accordion
              title={`Assigned Stores (${
                mode === "create"
                  ? selectedStoreIds.length
                  : assignedStores.length
              })`}
              icon={LifeBuoy}
              open={storesOpen}
              onToggle={() => setStoresOpen(!storesOpen)}
            >
              <div className="p-4 space-y-4">
                {(mode === "create" || mode === "edit") && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      {mode === "create"
                        ? "Assign to store (optional)"
                        : "Assign to additional stores"}
                    </label>
                    <select
                      multiple
                      className="w-full border rounded-lg px-3 py-2 text-sm min-h-[120px]"
                      value={selectedStoreIds}
                      onChange={(e) => {
                        const ids = Array.from(
                          e.target.selectedOptions,
                          (o) => o.value,
                        );
                        setSelectedStoreIds(ids);
                      }}
                    >
                      {allStores
                        .filter(
                          (s) =>
                            mode === "create" ||
                            !assignedStores.some((a) => a.id === s.id),
                        )
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                    <p className="text-xs text-gray-500 mt-1">
                      Hold Ctrl (Windows) or Cmd (Mac) to select multiple stores.
                      Use the remove button on a store card to unlink it from this product.
                    </p>
                  </div>
                )}

                {mode !== "create" && (
                  <>
                    {assignedStores.length === 0 ? (
                      <p className="text-gray-500">No stores assigned yet.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {assignedStores.map((store) => (
                          <div
                            key={store.assignment_id ?? store.id}
                            className="relative flex items-center gap-3 p-3 rounded-lg border bg-white shadow-sm hover:shadow-md transition"
                          >
                            <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center">
                              <LifeBuoy size={18} className="text-blue-600" />
                            </div>

                            <div className="flex-1 min-w-0">
                              <p className="font-semibold truncate">{store.name}</p>
                              <p className="font-semibold p-0 mb-0">
                                Product Price: €
                                {Number(store.price).toFixed(2)}
                              </p>
                            </div>

                            {mode === "edit" && store.assignment_id != null && (
                              <button
                                type="button"
                                disabled={unassigningId === store.assignment_id}
                                onClick={() =>
                                  handleUnassignStore(store.assignment_id)
                                }
                                className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full text-red-600 hover:bg-red-50 disabled:opacity-50"
                                title={`Remove from ${store.name}`}
                              >
                                {unassigningId === store.assignment_id ? (
                                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-red-600 border-t-transparent" />
                                ) : (
                                  <X size={16} />
                                )}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </Accordion>
          </div>

          <div className="flex justify-end gap-3 my-4">
            <Link
              href="/products"
              className={`btn btn-secondary ${saving ? "pointer-events-none opacity-50" : ""}`}
            >
              Cancel
            </Link>
            {mode !== "view" && (
              <button
                type="submit"
                disabled={saving}
                className="bg-blue-600 text-white px-6 py-2 rounded inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed min-w-[140px]"
              >
                {saving && (
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                    aria-hidden="true"
                  />
                )}
                {saving
                  ? "Saving..."
                  : mode === "edit"
                    ? "Update Product"
                    : "Add Product"}
              </button>
            )}
          </div>

        </form>
      </div>

      <LoaderOverlay
        show={saving || unassigningId != null}
        message={
          unassigningId != null
            ? "Removing product from store..."
            : "Saving product..."
        }
      />
    </div>
  );
}

/*
  const discountOptions = [
    { value: "percentage", label: "Percentage (%)" },
    { value: "fixed", label: "Fixed Amount" },
  ];

  // ---------------- B2B ----------------

  const addTier = () => {
    setB2bPrices([...b2bPrices, { min_quantity: 1, price: 0 }]);
  };

  const updateTier = (index: number, field: keyof TierPrice, value: number) => {
    const updated = [...b2bPrices];
    updated[index][field] = value;
    setB2bPrices(updated);
  };

  const removeTier = (index: number) => {
    setB2bPrices(b2bPrices.filter((_, i) => i !== index));
  };
*/

// 👇 UPDATE THIS LINE TO EXTRACT THE ARRAY SAFELY 👇
/* fetch("/api/media")
      .then((r) => r.json())
      .then((d) => {
        console.log("Raw API Response structure (d) === ", d);
        console.log("Target paginated media array (d.media) === ", d.media);

        // 🚀 Update: Extracts from d.media to align with your API pagination wrapper
        const mediaArray = d.media || d.items || d.data || d;

        setMedia(Array.isArray(mediaArray) ? mediaArray : []);
      })
      .catch((err) =>
        console.error("Error setting media state grid array:", err),
      );*/

/* const mediaGrid = useMemo(() => {
    // If in view mode, only show selected media
    const itemsToRender =
      mode === "view"
        ? media.filter((item) => selectedMedia.includes(item.media_id))
        : media;

    return itemsToRender.map((item) => {
      const isSelected = selectedMedia.includes(item.media_id);
      const isPrimary = primaryMedia === item.media_id;

      return (
        <div
          key={item.media_id}
          onClick={() => {
            if (mode === "edit" || mode === "create") {
              setSelectedMedia((prev) =>
                isSelected
                  ? prev.filter((id) => id !== item.media_id)
                  : [...prev, item.media_id],
              );
              if (!primaryMedia) setPrimaryMedia(item.media_id);
            }
          }}
          className={`relative cursor-pointer rounded border bg-white p-1 transition ${
            isSelected ? "ring-2 ring-blue-500" : "hover:shadow-md"
          }`}
        >
          <Image
            src={getThumb(item.file_url, 200)}
            alt={item.file_name}
            width={200}
            height={200}
            className="rounded object-cover"
          />

          {isPrimary && (
            <span className="absolute left-1 top-1 rounded bg-blue-600 px-2 py-0.5 text-xs text-white">
              Primary
            </span>
          )}

          {isSelected && (mode === "edit" || mode === "create") && (
            <div className="absolute inset-0 rounded bg-blue-500/10" />
          )}
        </div>
      );
    });
  }, [media, selectedMedia, primaryMedia, mode]); */
