// components/platform/Sidebar.tsx
"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import PerfectScrollbar from "react-perfect-scrollbar";
import "react-perfect-scrollbar/dist/css/styles.css";
import { ChevronsLeft } from "react-feather";

const PLATFORM_MENU = [
  {
    label: "Main",
    submenuHdr: "Main",
    submenuItems: [
      {
        label: "Dashboard",
        icon: "layout-grid",
        link: "/platform/dashboard",
        submenu: false,
      },
    ],
  },

  {
    label: "System Activity",
    submenu: true,
    submenuHdr: "Activity",
    submenuItems: [
      {
        label: "Orders",
        icon: "receipt",
        link: "/platform/orders",
        submenu: false,
      },
      {
        label: "Returns",
        icon: "receipt",
        link: "/platform/returns",
        submenu: false,
      },
      {
        label: "Reviews",
        icon: "message",
        link: "/platform/reviews",
        submenu: false,
      },
    ],
  },

  {
    label: "Partner Stores",
    submenu: true,
    submenuHdr: "Partner Stores",
    submenuItems: [
      {
        label: "Partners",
        icon: "building-store",
        link: "/platform/partners",
        submenu: false,
      },
      {
        label: "Stores",
        icon: "building-store",
        link: "/platform/stores",
        submenu: false,
      },
    ],
  },

  {
    label: "Inventory",
    submenu: true,
    submenuHdr: "Inventory",
    submenuItems: [
      {
        label: "Category",
        link: "/category",
        icon: "list-details",
        submenu: false,
      },
      {
        label: "Sub Category",
        link: "/sub-categories",
        icon: "carousel-vertical",
        submenu: false,
      },
      { label: "Brands", link: "/brand", icon: "triangles", submenu: false },
      { label: "Products", link: "/products", icon: "box", submenu: false },
      {
        label: "Store Assignments",
        link: "/platform/store-assignments",
        icon: "building-store",
        submenu: false,
      },
      {
        label: "Create Product",
        link: "/products/new",
        icon: "table-plus",
        submenu: false,
      },
      { label: "Media", link: "/media", icon: "table-plus", submenu: false },
      { label: "Promos", link: "/products/promos", icon: "gift", submenu: false },
      { label: "Discounts", link: "/products/discounts", icon: "discount", submenu: false },
    ],
  },

  {
    label: "Recipes",
    submenu: true,
    submenuHdr: "Recipes",
    submenuItems: [
      {
        label: "Recipe Categories",
        link: "/recipe-categories",
        icon: "list-details",
        submenu: false,
      },
      { label: "All Recipes", link: "/recipes", icon: "box", submenu: false },
      {
        label: "Recipe Likes",
        link: "/recipes/favorites",
        icon: "heart",
        submenu: false,
      },
      {
        label: "Recipe Tags",
        link: "/recipe-tags",
        icon: "box",
        submenu: false,
      },
      { label: "Analytics", link: "/analytics", icon: "box", submenu: false },
      {
        label: "Create Receipe",
        link: "/recipes/new",
        icon: "table-plus",
        submenu: false,
      },
    ],
  },

  {
    label: "Tax",
    submenu: true,
    submenuHdr: "Tax",
    submenuItems: [
      {
        label: "Tax",
        link: "/platform/tax-rules",
        icon: "currency",
        submenu: false,
      },
    ],
  },

  {
    label: "Shipping",
    submenu: true,
    submenuHdr: "Shipping",
    submenuItems: [
      {
        label: "Shipping",
        link: "/platform/shipping/providers",
        icon: "truck",
        submenu: false,
      },
      {
        label: "Shipping Methods",
        link: "/platform/shipping/methods",
        icon: "tag",
        submenu: false,
      },
    ],
  },

  {
    label: "Packaging",
    submenu: true,
    submenuHdr: "Packaging",
    submenuItems: [
      {
        label: "Types",
        link: "/platform/packaging/types",
        icon: "gift",
        submenu: false,
      },
      {
        label: "Ribbons",
        link: "/platform/packaging/ribbons",
        icon: "shield",
        submenu: false,
      },
      {
        label: "Addons",
        link: "/platform/packaging/addons",
        icon: "archive",
        submenu: false,
      },
      {
        label: "Inventory",
        link: "/platform/packaging/inventory",
        icon: "package",
        submenu: false,
      },
      {
        label: "Rules",
        link: "/platform/packaging/rules",
        icon: "archive",
        submenu: false,
      },
      {
        label: "Orders",
        link: "/platform/packaging/orders",
        icon: "receipt",
        submenu: false,
      },
    ],
  },
  {
    label: "Configuration",
    submenu: true,
    submenuHdr: "Configuration",
    submenuItems: [
      {
        label: "Currencies",
        icon: "currency-euro",
        link: "/platform/currencies",
        submenu: false,
      },
      {
        label: "Currency Rates",
        icon: "exchange",
        link: "/platform/currency-rates",
        submenu: false,
      },
      {
        label: "Countries Default Currency",
        icon: "exchange",
        link: "/platform/country-currencies",
        submenu: false,
      },

      {
        label: "Billing",
        icon: "credit-card",
        link: "/platform/billing",
        submenu: false,
      },
      {
        label: "Users & Roles",
        icon: "users",
        link: "/platform/users",
        submenu: false,
      },
      {
        label: "Settings",
        icon: "settings-cog",
        link: "/platform/settings",
        submenu: false,
      },
      {
        label: "Activity",
        icon: "activity",
        link: "/platform/activity",
        submenu: false,
      },
    ],
  },
];

export default function PlatformSidebar() {
  const pathname = usePathname();

  const [subOpen, setSubOpen] = useState("");
  const [subSidebar, setSubSidebar] = useState("");
  const [isMini, setIsMini] = useState(false);
  const [expandMenus, setExpandMenus] = useState(false);
  const isHoverDisabledRef = useRef(false);

  useEffect(() => {
    setIsMini(document.body.classList.contains("mini-sidebar"));

    const handleSync = () => {
      const isMiniActive = document.body.classList.contains("mini-sidebar");
      setIsMini(isMiniActive);
      if (isMiniActive) {
        document.body.classList.remove("expand-menu");
        setExpandMenus(false);
        isHoverDisabledRef.current = true;
      }
    };

    window.addEventListener("sidebar-toggle", handleSync);
    return () => window.removeEventListener("sidebar-toggle", handleSync);
  }, []);

  const toggleSidebar = (title: string) => {
    setSubOpen(subOpen === title ? "" : title);
  };

  const toggleSubSidebar = (title: string) => {
    setSubSidebar(subSidebar === title ? "" : title);
  };

  const handleSidebar = () => {
    const isNowMini = document.body.classList.toggle("mini-sidebar");
    if (isNowMini) {
      document.body.classList.remove("expand-menu");
      setExpandMenus(false);
      isHoverDisabledRef.current = true;
    }
    window.dispatchEvent(new Event("sidebar-toggle"));
  };

  const expandMenuOpen = () => {
    if (document.body.classList.contains("mini-sidebar") && !isHoverDisabledRef.current) {
      setExpandMenus(true);
      document.body.classList.add("expand-menu");
    }
  };

  const expandMenuClose = () => {
    isHoverDisabledRef.current = false;
    setExpandMenus(false);
    document.body.classList.remove("expand-menu");
  };

  useEffect(() => {
    document.body.classList.toggle("expand-menu", expandMenus);
  }, [expandMenus]);

  return (
    <div
      className={`sidebar pb-28 ${isMini ? "" : "active"} ${expandMenus ? "expand-menu" : ""}`}
      onMouseOver={expandMenuOpen}
      onMouseLeave={expandMenuClose}
      id="sidebar"
    >
      <div className={`sidebar-logo p-3 flex items-center ${isMini ? "justify-center" : "justify-between"}`}>
        <Link href="/platform/dashboard" className={`logo ${isMini ? "hidden" : ""}`}>
          <img src="/assets/img/logo.svg" alt="Logo" />
        </Link>
        <Link
          href="/platform/dashboard"
          className={`logo-small ${isMini ? "flex items-center justify-center w-full" : "hidden"}`}
        >
          <img
            src="/assets/img/logo-small.svg"
            alt="Logo"
            className="h-8 w-8 object-contain"
          />
        </Link>
        <button
          onClick={handleSidebar}
          className={`p-1 hover:bg-gray-100 rounded-md transition-colors ${isMini ? "hidden" : ""}`}
          title="Collapse sidebar"
        >
          <ChevronsLeft className="w-5 h-5" />
        </button>
      </div>
      <PerfectScrollbar>
        <div className="sidebar-inner slimscroll">
          <div id="sidebar-menu" className="sidebar-menu">
            <ul className="pb-8">
              {PLATFORM_MENU.map((mainItem, idx) => (
                <li key={idx} className="submenu-open">
                  <h6 className="submenu-hdr">{mainItem.submenuHdr}</h6>
                  <ul>
                    {mainItem.submenuItems?.map((item, i) => (
                      <li key={i} className={item.submenu ? "submenu" : ""}>
                        <Link
                          href={item.link || "#"}
                          className={`${pathname === item.link ? "active" : ""}`}
                          onClick={() => toggleSidebar(item.label)}
                        >
                          <i className={`ti ti-${item.icon} me-2`} />
                          <span>{item.label}</span>
                          {item.submenu && <span className="menu-arrow" />}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </PerfectScrollbar>
    </div>
  );
}

/* <PerfectScrollbar>
        <div className="sidebar-inner slimscroll">
          <div id="sidebar-menu" className="sidebar-menu">
            <ul>
              {PLATFORM_MENU.map((item) => (
                <li key={item.link} className={pathname.startsWith(item.link) ? "active" : ""}>
                  <Link href={item.link}>
                    <i className={`ti ti-${item.icon} me-2`} />
                    <span>{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </PerfectScrollbar> */
