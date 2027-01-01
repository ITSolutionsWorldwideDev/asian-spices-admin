export default function BundleOrderContents({
  products,
  showSku = false,
}: {
  products: {
    name?: string | null;
    product_name?: string | null;
    sku?: string | null;
    quantity: number;
  }[];
  showSku?: boolean;
}) {
  return (
    <ul className="mt-2 space-y-0.5 text-xs font-normal text-gray-600">
      {products.map((product, index) => (
        <li key={`${product.name || product.product_name || "product"}-${index}`}>
          {product.name || product.product_name}
          {showSku && product.sku ? ` · ${product.sku}` : ""}
          {product.quantity > 1 ? ` × ${product.quantity}` : ""}
        </li>
      ))}
    </ul>
  );
}
