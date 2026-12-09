"use client";

import { useEffect, useState } from "react";
import { getStaffComplaints } from "@/lib/api";

export function ManagerComplaintsNavBadge() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let mounted = true;
    let timer: NodeJS.Timeout;

    const fetchCount = async () => {
      try {
        const res = await getStaffComplaints();
        if (res.success && Array.isArray(res.data) && mounted) {
          const openCount = res.data.filter(
            (c) => c.status === "open" || c.status === "awaiting_return" || c.status === "under_review",
          ).length;
          setCount(openCount);
        }
      } catch {
        // ignore
      }
      if (mounted) {
        timer = setTimeout(fetchCount, 30000);
      }
    };

    void fetchCount();

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, []);

  if (count === 0) return null;

  return (
    <span className="ml-auto inline-flex h-5 items-center justify-center rounded-full bg-red-500 px-2 text-[10px] font-bold text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}
