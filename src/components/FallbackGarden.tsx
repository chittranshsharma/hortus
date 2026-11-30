import React from 'react';
import { SITE_NAME } from '../config';

interface FallbackGardenProps {
  /** Optional explanation shown over the static garden image */
  reason?: string;
}

export const FallbackGarden: React.FC<FallbackGardenProps> = ({
  reason = "Your browser couldn't open the 3D garden. Here is a quiet still instead.",
}) => {
  return (
    <div className="fallback" role="region" aria-label={`${SITE_NAME} static fallback`}>
      <img
        src="/media/garden.webp"
        alt="White lilies blooming beside an English cottage garden border"
        className="fallback-img"
      />
      <p className="fallback-msg">{reason}</p>
    </div>
  );
};

export default FallbackGarden;
