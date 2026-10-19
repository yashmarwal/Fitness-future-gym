"use client";

import { useEffect } from "react";
import { driver } from "driver.js";
import "driver.js/dist/driver.css";

const SEEN_KEY = "ff-dashboard-tour-seen";
const SHOW_DELAY_MS = 1000;

// A one-time, five-step walkthrough on a member's first dashboard visit —
// scoped entirely to the fast-rendering shell above DashboardBelowFold's
// Suspense boundary (the check-in button, the top Quick Actions row, the
// workout timer), never anything inside it. Those stream in on their own
// schedule (DashboardBelowFold awaits 7 queries), so a step targeting one
// of them could fire before the element exists; the shell above it is
// always present by the time this component mounts, so there's nothing to
// wait for or poll — same reasoning DashboardPage's own comment gives for
// why that split exists in the first place. Theme overrides for driver.js's
// own (light, generic) popover live in globals.css under .ff-tour-popover,
// not here — real class names read from node_modules/driver.js's own CSS,
// not guessed.
export default function DashboardTour() {
  useEffect(() => {
    if (localStorage.getItem(SEEN_KEY)) return;

    const id = setTimeout(() => {
      const tour = driver({
        showProgress: true,
        animate: true,
        overlayColor: "rgba(0,0,0,0.75)",
        popoverClass: "ff-tour-popover",
        nextBtnText: "Next",
        prevBtnText: "Back",
        doneBtnText: "Let's Go",
        onDestroyed: () => {
          try {
            localStorage.setItem(SEEN_KEY, "1");
          } catch {
            // Storage blocked (private mode, quota) — worst case the tour
            // replays next visit, nothing else depends on this persisting.
          }
        },
        steps: [
          {
            popover: {
              title: "Welcome To Fitness Future",
              description: "A 30-second look at where everything lives — skip anytime with the X.",
            },
          },
          {
            element: '[data-tour-id="checkin"]',
            popover: {
              title: "Mark Attendance",
              description: "Tap this every time you're on the floor — it's what keeps your streak alive.",
              side: "bottom",
              align: "start",
            },
          },
          {
            element: '[data-tour-id="quick-actions-top"]',
            popover: {
              title: "Your Fastest Routes",
              description: "Beast Mode, Playground, logging a workout, and your BMI calculator — one tap away.",
              side: "bottom",
              align: "center",
            },
          },
          {
            element: '[data-tour-id="workout-timer"]',
            popover: {
              title: "Workout Timer",
              description: "Start this when you begin training to track how long each session runs.",
              side: "top",
              align: "center",
            },
          },
          {
            popover: {
              title: "That's The Basics",
              description: "Everything else — nutrition, progress, settings — is one tap away from here. See you on the floor.",
            },
          },
        ],
      });
      tour.drive();
    }, SHOW_DELAY_MS);

    return () => clearTimeout(id);
  }, []);

  return null;
}
