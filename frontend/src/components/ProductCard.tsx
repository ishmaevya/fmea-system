import { Card } from "react-bootstrap";
import { Link } from "react-router-dom";
import type { Product } from "../api/types";
import { ProductStatusBadge } from "./StatusBadges";
import "./ProductCard.css";

interface ProductCardProps {
  product: Product;
  onArchive?: (product: Product) => void;
}

export function ProductCard({ product, onArchive }: ProductCardProps) {
  return (
    <Card className="product-card h-100">
      <div className="product-card-head">
        <span className="product-card-code">{product.code}</span>
        <ProductStatusBadge status={product.status} />
      </div>
      {product.primary_image_url && (
        <div className="product-card-image">
          <img
            src={product.primary_image_url}
            alt={product.name}
            loading="lazy"
          />
        </div>
      )}
      <Card.Body className="product-card-body">
        <Card.Title className="product-card-title">{product.name}</Card.Title>
        <div className="product-card-stats">
          <div>
            <strong>{product.variants_count}</strong>
            <span>исполнения</span>
          </div>
          <div>
            <strong>{product.components_count}</strong>
            <span>компоненты</span>
          </div>
          <div>
            <strong>{product.revisions_count}</strong>
            <span>ревизии</span>
          </div>
        </div>
        <div className="product-card-actions">
          <Link
            to={`/products/${product.id}`}
            className="fmea-button product-card-button"
          >
            Подробнее
          </Link>
          {product.status === "active" && onArchive && (
            <button
              type="button"
              className="fmea-button fmea-button-danger product-card-button"
              onClick={() => onArchive(product)}
            >
              Архивировать
            </button>
          )}
        </div>
      </Card.Body>
    </Card>
  );
}
