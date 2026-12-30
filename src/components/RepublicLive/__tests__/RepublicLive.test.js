/*
 * Tests the "The republic, live" panel: its messages, rows and links.
 * Run: yarn jest src/components/RepublicLive
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RepublicLive from '../index';

const mockPush = jest.fn();
jest.mock('react-router-dom', () => ({ useHistory: () => ({ push: mockPush }) }));

describe('RepublicLive', () => {
  it('says a request is still running', () => {
    render(<RepublicLive />);

    expect(screen.getByText('Reading the agenda…')).toBeInTheDocument();
    expect(screen.getByText('Reading the treasury record…')).toBeInTheDocument();
    expect(screen.getByText('Reading the statistics…')).toBeInTheDocument();
  });

  it('says a request failed', () => {
    render(<RepublicLive agendaFailed spendingFailed figuresFailed />);

    expect(screen.getByText('The agenda could not be read just now.')).toBeInTheDocument();
    expect(screen.getByText('The treasury record could not be read just now.')).toBeInTheDocument();
    expect(screen.getByText('The statistics could not be read just now.')).toBeInTheDocument();
  });

  it('says the answer was empty', () => {
    render(<RepublicLive hasAgenda hasSpending hasFigures />);

    expect(screen.getByText('Nothing is scheduled to execute.')).toBeInTheDocument();
    expect(screen.getByText('No spending has been recorded.')).toBeInTheDocument();
    expect(screen.getByText('No figures were reported.')).toBeInTheDocument();
  });

  it('draws a scheduled call that opens the voting page', async () => {
    render(<RepublicLive
      scheduled={[{
        key: 'a', title: 'New law', when: '1h', block: 1234567,
      }]}
    />);

    await userEvent.click(screen.getByRole('button', { name: /New law.*in 1h · block #1,234,567/ }));

    expect(mockPush).toHaveBeenCalledWith('/home/voting/referendum');
  });

  it('shows the dollar value when the amount is not known', () => {
    render(<RepublicLive
      payments={[
        {
          key: 'a', amount: '4 LLD', usd: '240', what: 'Hosting',
        },
        {
          key: 'b', amount: null, usd: '99', what: null,
        },
        {
          key: 'c', amount: null, usd: null, what: null,
        },
      ]}
    />);

    const rows = screen.getAllByRole('button').map((row) => row.textContent);
    expect(rows).toEqual(['4 LLD — Hosting · $240', '$99', 'Payment']);
  });
});
