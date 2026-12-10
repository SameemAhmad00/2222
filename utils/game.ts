export function checkWinner(board: ('X' | 'O' | '')[]): { winner: 'X' | 'O' | 'draw', line?: number[] } | null {
  if (!board) {
    return null;
  }

  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
    [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
    [0, 4, 8], [2, 4, 6]             // diagonals
  ];

  for (let i = 0; i < lines.length; i++) {
    const [a, b, c] = lines[i];
    const player = board[a];
    if ((player === 'X' || player === 'O') && player === board[b] && player === board[c]) {
      return { winner: player, line: lines[i] };
    }
  }

  for (let i = 0; i < 9; i++) {
    const cell = board[i];
    if (cell !== 'X' && cell !== 'O') {
      return null;
    }
  }

  return { winner: 'draw' };
}