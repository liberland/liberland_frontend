/*
 * Tests the task list on the dashboard: its messages, rows and links.
 * Run: yarn jest src/components/PendingTasks
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PendingTasks from '../index';

const mockPush = jest.fn();
jest.mock('react-router-dom', () => ({ useHistory: () => ({ push: mockPush }) }));

const task = (key) => ({
  key, kind: 'Your vote', title: `Task ${key}`, context: 'Referendum #1', blocksLeft: 600, route: `/${key}`,
});

describe('PendingTasks', () => {
  beforeEach(() => mockPush.mockClear());

  it('asks for a wallet first', () => {
    render(<PendingTasks tasks={[task('a')]} />);

    expect(screen.getByText(/Connect a wallet/)).toBeInTheDocument();
  });

  it('tells loading from having nothing to do', () => {
    const { rerender } = render(<PendingTasks isSignedIn isLoading />);
    expect(screen.getByText('Checking the chain…')).toBeInTheDocument();

    rerender(<PendingTasks isSignedIn />);
    expect(screen.getByText(/Nothing is waiting on you/)).toBeInTheDocument();
  });

  it('never says there is nothing to do when something could not be read', () => {
    const { rerender } = render(<PendingTasks isSignedIn hasFailed />);
    expect(screen.getByText(/could not all be read/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is waiting on you/)).not.toBeInTheDocument();

    rerender(<PendingTasks isSignedIn hasFailed tasks={[task('a')]} />);
    expect(screen.getByText('Task a')).toBeInTheDocument();
    expect(screen.getByText(/Some tasks may be missing/)).toBeInTheDocument();
  });

  it('shows known tasks while others are still loading', () => {
    render(<PendingTasks isSignedIn isLoading tasks={[task('a')]} />);

    expect(screen.getByText('Task a')).toBeInTheDocument();
    expect(screen.getByText('1h left')).toBeInTheDocument();
  });

  it('counts the tasks over the limit', () => {
    render(<PendingTasks isSignedIn limit={1} tasks={[task('a'), task('b'), task('c')]} />);

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByText('and 2 more')).toBeInTheDocument();
  });

  it('opens a task with the mouse and from the keyboard', () => {
    render(<PendingTasks isSignedIn tasks={[task('a')]} />);
    const row = screen.getByRole('link');

    fireEvent.click(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    fireEvent.keyDown(row, { key: 'Tab' }); // must only move the focus

    expect(mockPush.mock.calls).toEqual([['/a'], ['/a'], ['/a']]);
  });
});
