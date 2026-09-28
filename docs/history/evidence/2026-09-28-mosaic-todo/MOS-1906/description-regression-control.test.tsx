import { render, screen } from '@testing-library/react';
import React from 'react';
import Checkbox from '@root/components/Checkbox';

it('keeps a described Checkbox tooltip anchor outside aria-hidden label text', () => {
  render(<Checkbox checked={false} label="Dog" description="Help for Dog" />);
  const label = screen.getByText('Dog').closest('label');
  expect(label).not.toBeNull();
  const anchor = label?.querySelector('svg[aria-describedby]');
  expect(anchor).not.toBeNull();
  // The decorative SVG itself may be aria-hidden; its containing label text
  // surface must not hide the tooltip anchor and its aria-describedby link.
  expect(anchor?.parentElement?.closest('[aria-hidden="true"]')).toBeNull();
});
