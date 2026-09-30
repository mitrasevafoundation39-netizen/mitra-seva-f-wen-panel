'use client';

import { useState } from 'react';
import { Select, Input } from 'antd';

// वारिसदार से संबंध — dropdown के विकल्प
export const RELATION_OPTIONS = [
  'पिता', 'माता', 'पुत्र', 'पुत्री', 'पति', 'पत्नी', 'भाई', 'बहन',
  'दादा', 'दादी', 'नाना', 'नानी', 'पोता', 'पोती', 'चाचा', 'चाची',
  'ताऊ', 'ताई', 'मामा', 'मामी', 'बुआ', 'फूफा', 'अन्य',
];

const OTHER = 'अन्य';

/**
 * Antd Form.Item के अंदर इस्तेमाल होने वाला controlled field।
 * Form में अंतिम value हमेशा एक string ही रहती है (पहले की तरह),
 * इसलिए PDF, सूची और पुराना data बिना बदलाव के काम करते रहते हैं।
 * "अन्य" चुनने पर एक text box खुलता है जिसमें संबंध लिखा जा सकता है।
 * पुराने records जिनमें सूची से बाहर का संबंध लिखा है, वे "अन्य" + text में दिखते हैं।
 */
export default function RelationSelect({ value, onChange, disabled, placeholder = 'संबंध चुनें' }) {
  const isCustomValue = !!value && !RELATION_OPTIONS.includes(value);
  const [otherMode, setOtherMode] = useState(isCustomValue);
  const showOther = otherMode || isCustomValue;

  const handleSelect = (v) => {
    if (v === OTHER) {
      setOtherMode(true);
      onChange?.('');
    } else {
      setOtherMode(false);
      onChange?.(v);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Select
        showSearch
        allowClear
        disabled={disabled}
        placeholder={placeholder}
        value={showOther ? OTHER : value || undefined}
        onChange={(v) => (v === undefined ? (setOtherMode(false), onChange?.('')) : handleSelect(v))}
        options={RELATION_OPTIONS.map((r) => ({ label: r, value: r }))}
        optionFilterProp="label"
      />
      {showOther && (
        <Input
          disabled={disabled}
          placeholder="संबंध लिखें"
          value={value || ''}
          onChange={(e) => onChange?.(e.target.value)}
        />
      )}
    </div>
  );
}
