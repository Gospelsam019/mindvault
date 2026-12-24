import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Resource } from '../types/resource';

interface ResourceCardProps {
  resource: Resource;
  onPreview?: (resource: Resource) => void;
  onBuy?: (resource: Resource) => void;
}

const ResourceCardComponent: React.FC<ResourceCardProps> = ({
  resource,
  onPreview,
  onBuy,
}) => {
  const { t } = useTranslation();

  return (
    <article
      className="resource-card"
      data-resource-id={resource.id}
      aria-label={resource.title}
    >
      <header className="resource-card__header">
        <h3 className="resource-card__title">{resource.title}</h3>
        {resource.category && (
          <span className="resource-card__category">{resource.category}</span>
        )}
      </header>

      {resource.description && (
        <p className="resource-card__description">{resource.description}</p>
      )}

      <footer className="resource-card__footer">
        {resource.price !== undefined && (
          <span className="resource-card__price">{resource.price}</span>
        )}
        <div className="resource-card__actions">
          {onPreview && (
            <button
              type="button"
              className="resource-card__preview"
              onClick={() => onPreview(resource)}
            >
              {t('catalog.preview', 'Preview')}
            </button>
          )}
          {onBuy && (
            <button
              type="button"
              className="resource-card__buy"
              onClick={() => onBuy(resource)}
            >
              {t('catalog.buy', 'Buy')}
            </button>
          )}
        </div>
      </footer>
    </article>
  );
};

const ResourceCard = memo(ResourceCardComponent, (prev, next) => {
  return (
    prev.resource.id === next.resource.id &&
    prev.resource.title === next.resource.title &&
    prev.resource.description === next.resource.description &&
    prev.resource.category === next.resource.category &&
    prev.resource.price === next.resource.price &&
    prev.onPreview === next.onPreview &&
    prev.onBuy === next.onBuy
  );
});

export default ResourceCard;
