import { Ticket } from 'lucide-react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

function AppShell() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
      <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-6 py-4 shadow-sm">
        <Ticket className="h-6 w-6 text-slate-700" aria-hidden="true" />
        <h1 className="text-lg font-semibold tracking-tight">
          Event Ticket Booking System
        </h1>
      </div>
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="*" element={<AppShell />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
