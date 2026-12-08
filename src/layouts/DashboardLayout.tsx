import { Outlet } from "react-router-dom";
import { useState } from "react";

import Navbar from "../components/Navbar";
import Sidebar from "../components/Sidebar";

function DashboardLayout() {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <div className="min-h-screen bg-paper dark:bg-ink max-w-full overflow-x-hidden relative isolate">
            {/* Subtle ambient telemetry atmosphere */}
            <div className="pointer-events-none fixed inset-0 -z-10 bg-dev-grid" />
            <div className="pointer-events-none fixed -top-40 left-1/4 -z-10 h-112 w-112 rounded-full bg-ember/10 blur-[130px] dark:bg-ember/8" />
            <div className="pointer-events-none fixed top-1/3 -right-24 -z-10 h-96 w-96 rounded-full bg-ai/10 blur-[140px] dark:bg-ai/10" />

            <Sidebar isOpen={isOpen} onClose={() => setIsOpen(false)} />
            <div className="md:pl-64 flex flex-col min-h-screen min-w-0 max-w-full overflow-x-hidden">
                <Navbar isOpen={isOpen} setIsOpen={setIsOpen} />
                <main className="flex-1 p-4 sm:p-6 min-w-0 max-w-full overflow-x-hidden">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}

export default DashboardLayout;
