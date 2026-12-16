import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PublicNavbar } from '../PublicNavbar';

afterEach(cleanup);

describe('PublicNavbar', () => {
  it('leva à página de embaixadores no computador e no celular', () => {
    const { container } = render(<PublicNavbar />);
    const barra = within(screen.getByRole('navigation', { name: 'Navegação pública' }));
    expect(barra.getByRole('link', { name: 'Seja embaixador' })).toHaveAttribute('href', '/embaixadores');

    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
    const menu = within(container.querySelector('#mobile-menu') as HTMLElement);
    expect(menu.getByRole('link', { name: 'Seja embaixador' })).toHaveAttribute('href', '/embaixadores');
  });
});
