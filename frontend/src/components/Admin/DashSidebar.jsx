/**
 * Dashboard sidebar: role-aware navigation via ?tab=.
 * Admins: Overview, Profile, Courses, then the admin tabs below.
 * Instructors: Overview, Profile, and a Teaching group (My Courses,
 * My Students, My Earnings).
 * Collapses to icons on desktop; slides in over the page on mobile.
 * AdminDashboard enforces the same role rules for typed URLs.
 *
 * @component
 * @author Gikonyo Mwema
 */

import { useEffect, useState } from "react";
import { Sidebar, Tooltip } from "flowbite-react";
import { 
  HiUser, 
  HiArrowSmRight, 
  HiDocumentText, 
  HiOutlineUserGroup, 
  HiAnnotation,  
  HiClipboardCheck,
  HiAcademicCap,
  HiShoppingBag,
  HiOutlineViewGrid,
  HiMail,
  HiChartPie,
  HiSpeakerphone,
  HiCurrencyDollar,
  HiInformationCircle,
  HiUserAdd,
} from "react-icons/hi";
import { useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { signOut } from "../../redux/user/userSlice"; 

export default function DashSidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  
  const { currentUser } = useSelector((state) => state.user);
  
  // ════════════════ STATE ════════════════
  const [tab, setTab] = useState("");              // Currently active tab from URL
  const [collapsed, setCollapsed] = useState(false); // Desktop collapse state
  const [mobileOpen, setMobileOpen] = useState(false); // Mobile sidebar open state

  // ════════════════ ROLE CHECKS ════════════════
  const isAdmin = currentUser?.isAdmin;           // Admin permission flag
  const isInstructor = currentUser?.isInstructor; // Instructor permission flag

  /**
   * SYNC URL WITH TAB STATE
   * Parses URL query parameter to highlight active menu item
   */
  useEffect(() => {
    const urlParams = new URLSearchParams(location.search);
    const tabFromUrl = urlParams.get("tab");
    if (tabFromUrl) {
      setTab(tabFromUrl);
    }
  }, [location.search]);

  /**
   * HANDLE TAB NAVIGATION
   * Navigates to tab by setting URL query parameter
   * On mobile: closes sidebar after navigation
   * 
   * @param {string} tabName - Tab identifier (e.g., 'posts', 'users', 'courses')
   */
  const handleTabClick = (tabName) => {
    navigate(`/dashboard?tab=${tabName}`);
    // Close mobile sidebar after selection
    if (window.innerWidth < 768) {
      setMobileOpen(false);
    }
  };

  /**
   * TOGGLE SIDEBAR
   * - Desktop: Toggles collapsed state (w-56 → w-20)
   * - Mobile: Toggles mobile sidebar visibility
   */
  const toggleSidebar = () => {
    if (window.innerWidth < 768) {
      setMobileOpen(!mobileOpen);
    } else {
      setCollapsed(!collapsed);
    }
  };

  /**
   * SIGN OUT HANDLER
   * Dispatches Redux signOut action and redirects to login
   * Handles errors gracefully with console logging
   */
  const handleSignOut = async () => {
    try {
      await dispatch(signOut()).unwrap();
      navigate("/sign-in");
    } catch (error) {
      console.error("Sign out error:", error.message);
    }
  };

  // ════════════════ ADMIN-ONLY MENU ITEMS ════════════════
  // These tabs only appear for users with isAdmin=true
  const adminTabs = [
    { id: "posts", name: "Posts", icon: HiDocumentText },
    { id: "enrollments", name: "Enrollments", icon: HiShoppingBag },
    { id: "users", name: "Users", icon: HiOutlineUserGroup },
    { id: "comments", name: "Comments", icon: HiAnnotation },
    { id: "newsletter", name: "Newsletter", icon: HiMail },
    { id: "announcement", name: "Announcement", icon: HiSpeakerphone },
    { id: "services", name: "Services", icon: HiClipboardCheck },
    { id: "aboutus", name: "About Us", icon: HiInformationCircle },
    { id: "leads", name: "Leads", icon: HiUserAdd },
  ];

  // ════════════════ ROLE-AWARE COURSE TABS ════════════════
  // Instructors keep their teaching tabs; admins use the direct Courses item below.
  const courseTabs = [
        { id: "courses", name: "My Courses", icon: HiAcademicCap },
        { id: "my-students", name: "My Students", icon: HiOutlineUserGroup },
        { id: "my-earnings", name: "My Earnings", icon: HiCurrencyDollar },
      ];

  // Keep the Teaching group open while one of its tabs is active.
  const isCourseTabActive = courseTabs.some(t => t.id === tab);

  return (
    <>
      {/* ════════════════ MOBILE MENU TOGGLE ════════════════ */}
      {/* Hamburger button visible only on mobile */}
      <button 
        onClick={toggleSidebar}
        className="md:hidden fixed top-4 left-4 z-50 p-2 rounded-md bg-gray-200 dark:bg-gray-700"
        aria-label="Toggle sidebar menu"
      >
        <HiOutlineViewGrid className="w-6 h-6" />
      </button>

      {/* ════════════════ SIDEBAR CONTAINER ════════════════ */}
      <Sidebar 
        className={`w-full md:w-56 fixed md:relative z-40 transition-all duration-300 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${collapsed ? 'md:w-20' : ''}`}
        collapsed={collapsed}
      >
        <Sidebar.Items>
          <Sidebar.ItemGroup className="flex flex-col gap-1">

            {/* ─────────────── OVERVIEW (First Item) ─────────────── */}
            {/* Dashboard overview — available to both admins and instructors */}
            <Tooltip content="Overview" placement="right" trigger={collapsed ? "hover" : null}>
              <Sidebar.Item
                active={tab === "dash"}
                icon={HiChartPie}
                onClick={() => handleTabClick("dash")}
                as="button"
                type="button"
                className="cursor-pointer"
              >
                {!collapsed && "Overview"}
              </Sidebar.Item>
            </Tooltip>

            {/* ─────────────── PROFILE ─────────────── */}
            {/* User profile settings with role label */}
            <Tooltip content="Profile" placement="right" trigger={collapsed ? "hover" : null}>
              <Sidebar.Item
                active={tab === "profile"}
                icon={HiUser}
                label={isAdmin ? "Admin" : isInstructor ? "Instructor" : "User"}
                labelColor="dark"
                onClick={() => handleTabClick("profile")}
                as="button"
                type="button"
                className="cursor-pointer"
              >
                {!collapsed && "Profile"}
              </Sidebar.Item>
            </Tooltip>

            {/* ─────────────── COURSE MANAGEMENT ─────────────── */}
            {/* Admins go directly to the all-courses view; instructors keep teaching tabs. */}
            {isAdmin && (
              <Tooltip content="Courses" placement="right" trigger={collapsed ? "hover" : null}>
                <Sidebar.Item
                  active={tab === "courses"}
                  icon={HiAcademicCap}
                  onClick={() => handleTabClick("courses")}
                  as="button"
                  type="button"
                  className="cursor-pointer"
                >
                  {!collapsed && "Courses"}
                </Sidebar.Item>
              </Tooltip>
            )}

            {isInstructor && (
              <Sidebar.Collapse 
                icon={HiAcademicCap} 
                label="Teaching" 
                open={isCourseTabActive}
              >
                {courseTabs.map((item) => (
                  <Sidebar.Item
                    key={item.id}
                    active={tab === item.id}
                    icon={item.icon}
                    onClick={() => handleTabClick(item.id)}
                    as="button"
                    type="button"
                    className="cursor-pointer"
                  >
                    {item.name}
                  </Sidebar.Item>
                ))}
              </Sidebar.Collapse>
            )}

            {/* ─────────────── ADMIN-ONLY MANAGEMENT TABS ─────────────── */}
            {/* These sections only appear for admin users */}
            {isAdmin && adminTabs.map((item) => (
              <Tooltip key={item.id} content={item.name} placement="right" trigger={collapsed ? "hover" : null}>
                <Sidebar.Item
                  active={tab === item.id}
                  icon={item.icon}
                  onClick={() => handleTabClick(item.id)}
                  as="button"
                  type="button"
                  className="cursor-pointer"
                >
                  {!collapsed && item.name}
                </Sidebar.Item>
              </Tooltip>
            ))}

            {/* ─────────────── SIGN OUT ─────────────── */}
            {/* Logout button with sign-out action */}
            <Tooltip content="Sign Out" placement="right" trigger={collapsed ? "hover" : null}>
              <Sidebar.Item
                icon={HiArrowSmRight}
                onClick={handleSignOut}
                as="button"
                type="button"
                className="cursor-pointer"
              >
                {!collapsed && "Sign Out"}
              </Sidebar.Item>
            </Tooltip>
          </Sidebar.ItemGroup>
        </Sidebar.Items>

        {/* ════════════════ DESKTOP COLLAPSE TOGGLE ════════════════ */}
        {/* Floating button in bottom-right corner for expanding/collapsing sidebar */}
        {!mobileOpen && (
          <button 
            onClick={toggleSidebar}
            className="hidden md:block absolute -right-3 top-1/2 transform -translate-y-1/2 bg-gray-200 dark:bg-gray-700 rounded-full p-1 shadow-md"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <HiArrowSmRight className="w-5 h-5 rotate-180" />
            ) : (
              <HiArrowSmRight className="w-5 h-5" />
            )}
          </button>
        )}
      </Sidebar>

      {/* ════════════════ MOBILE OVERLAY ════════════════ */}
      {/* Semi-transparent backdrop that appears when mobile sidebar is open */}
      {/* Click to close sidebar (improves UX on mobile) */}
      {mobileOpen && (
        <div 
          className="md:hidden fixed inset-0 bg-black bg-opacity-50 z-30"
          onClick={() => setMobileOpen(false)}
          aria-label="Close sidebar overlay"
        />
      )}
    </>
  );
}