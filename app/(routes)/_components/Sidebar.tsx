"use client"

import React, { useContext, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { motion, AnimatePresence } from "motion/react"
import { UserButton, useClerk } from "@clerk/nextjs"
import { Home, LayoutDashboard, Sparkles, CircleHelp, X, Video, Settings, FileSearch, FolderOpen, BookOpen, GraduationCap, Bot, CircleUserRound, BriefcaseBusiness, MessagesSquare, ChevronUp, LogOut } from "lucide-react"
import { cn } from "@/lib/utils"
import { UserDetailContext } from "@/context/UserDetailContext"

const MenuOptions = [
  {
    name: "Home",
    path: "/",
    icon: Home,
  },
  {
    name: "Dashboard",
    path: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    name: "Mock Interview",
    path: "/mock-interview",
    icon: MessagesSquare,
  },
  {
    name: "Study Planner",
    path: "/study-planner",
    icon: GraduationCap,
  },
  {
    name: "Resume Match Analyzer",
    path: "/resume-match-analyzer",
    icon: FileSearch,
  },
  {
    name: "Jobs",
    path: "/jobs",
    icon: BriefcaseBusiness,
  },
  {
    name: "Manage Resume",
    path: "/manage-resume",
    icon: FolderOpen,
  },
  {
    name: "Practice Coach",
    path: "/practice-coach",
    icon: Video,
  },
  {
    name: "AI Study Room",
    path: "/study-room",
    icon: Bot,
  },
  {
    name: "Question Bank",
    path: "/question-bank",
    icon: BookOpen,
  },
  {
    name: "Upgrade",
    path: "/upgrade",
    icon: Sparkles,
  },
]

const UserMenuOptions = [
  {
    name: "My Profile",
    path: "/profile",
    icon: CircleUserRound,
  },
  {
    name: "How it works?",
    path: "/how-it-works",
    icon: CircleHelp,
  },
  {
    name: "Settings",
    path: "/settings",
    icon: Settings,
  },
]

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()

  return (
    <nav className="flex flex-1 flex-col gap-1 px-3">
      {MenuOptions.map((option) => {
        const isActive =
          option.path === "/"
            ? pathname === "/"
            : pathname?.startsWith(option.path)
        const Icon = option.icon
        return (
          <Link
            key={option.path}
            href={option.path}
            onClick={onNavigate}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              isActive
                ? "bg-sidebar-primary text-sidebar-primary-foreground"
                : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            )}
          >
            <Icon className="size-[18px] shrink-0" />
            <span className="truncate">{option.name}</span>
          </Link>
        )
      })}
    </nav>
  )
}

function SidebarUserFooter({ onNavigate }: { onNavigate?: () => void }) {
  const { userDetail } = useContext(UserDetailContext)
  const { signOut } = useClerk()
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [isOpen])

  const closeAll = () => {
    setIsOpen(false)
    onNavigate?.()
  }

  return (
    <div ref={containerRef} className="relative border-t border-sidebar-border">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-x-3 bottom-full mb-2 flex flex-col gap-1 rounded-lg border border-sidebar-border bg-sidebar p-1.5 shadow-lg"
          >
            {UserMenuOptions.map((option) => {
              const Icon = option.icon
              return (
                <Link
                  key={option.path}
                  href={option.path}
                  onClick={closeAll}
                  className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <Icon className="size-[18px] shrink-0" />
                  <span className="truncate">{option.name}</span>
                </Link>
              )
            })}
            <button
              type="button"
              onClick={() => {
                setIsOpen(false)
                onNavigate?.()
                signOut({ redirectUrl: "/" })
              }}
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <LogOut className="size-[18px] shrink-0" />
              <span className="truncate">Sign Out</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-sidebar-accent"
      >
        <span onClick={(e) => e.stopPropagation()}>
          <UserButton
            appearance={{
              elements: { avatarBox: "w-9 h-9" },
            }}
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-sidebar-foreground">
            {userDetail?.name || "Your account"}
          </p>
          <p className="truncate text-xs text-sidebar-foreground/60">
            {userDetail?.email || ""}
          </p>
        </div>
        <ChevronUp
          className={cn(
            "size-4 shrink-0 text-sidebar-foreground/60 transition-transform",
            isOpen ? "rotate-180" : ""
          )}
        />
      </button>
    </div>
  )
}

function SidebarBrand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
      <img src="/logo-icon.png" alt="" width={30} height={30} className="shrink-0 rounded-lg" />
      <span className="truncate text-base font-bold text-sidebar-foreground">
        Viva<span className="text-sidebar-primary">Loops</span>
      </span>
    </Link>
  )
}

interface SidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <SidebarBrand />
        <SidebarNav />
        <SidebarUserFooter />
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              key="backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="fixed inset-0 z-40 bg-black/40 lg:hidden"
              onClick={onClose}
            />
            <motion.aside
              key="drawer"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.22, ease: "easeOut" }}
              className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-sidebar lg:hidden"
            >
              <div className="flex items-center justify-between px-5 py-5">
                <Link href="/" onClick={onClose} className="flex items-center gap-2.5">
                  <img src="/logo-icon.png" alt="" width={28} height={28} className="rounded-lg" />
                  <span className="text-base font-bold text-sidebar-foreground">
                    Viva<span className="text-sidebar-primary">Loops</span>
                  </span>
                </Link>
                <button
                  onClick={onClose}
                  aria-label="Close menu"
                  className="flex size-8 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <X className="size-[18px]" />
                </button>
              </div>
              <SidebarNav onNavigate={onClose} />
              <SidebarUserFooter onNavigate={onClose} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}

export default Sidebar
