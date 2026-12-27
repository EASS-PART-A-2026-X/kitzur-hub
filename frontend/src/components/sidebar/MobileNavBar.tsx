/**
 * Sticky 56px phone header bar with a start-side Mantine Drawer holding the full navigation.
 */
import { Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconMenu2 } from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { ICON_SIZE } from "../../config/constants";
import { DRAWER_START_POSITION, PHONE_DRAWER_SIZE } from "../../config/shell";
import { dirOf } from "../../lib/text";
import { SidebarLogo } from "./SidebarLogo";

interface MobileNavBarBaseProps {
  /** Accessible label of the menu button and the Drawer dialog. */
  menuLabel: string;
  /** Accessible label of the `<nav>` landmark inside the Drawer. */
  navLabel: string;
  /** A form is open over the Drawer: Escape belongs to the form, and the Drawer stays. */
  covered: boolean;
  /** Render the navigation items inside the Drawer, receiving a callback that closes it. */
  renderNav: (onNavigate: () => void) => ReactNode;
}

type MobileNavBarProps = MobileNavBarBaseProps &
  (
    | {
        /** Show the KitzurHub SVG brand lockup in the sticky bar instead of plain text. */
        brand: true;
        title?: never;
      }
    | {
        /** Text shown in the sticky bar, such as the course name inside a course. */
        title: string;
        brand?: false;
      }
  );

/**
 * Render the phone sticky top bar and its start-side navigation Drawer.
 *
 * @param props Bar title or brand lockup, accessible labels, and drawer navigation renderer.
 * @returns The phone bar and Drawer.
 */
export function MobileNavBar(props: MobileNavBarProps) {
  const { menuLabel, navLabel, covered, renderNav } = props;
  const { pathname } = useLocation();
  const [opened, { open, close }] = useDisclosure(false);
  // Where the Drawer was opened: after a move to another page, focus belongs to that page.
  const [openedOn, setOpenedOn] = useState(pathname);

  // Close the drawer whenever a link or course switch moves to another route.
  useEffect(() => {
    void pathname;
    close();
  }, [pathname, close]);

  return (
    <>
      <header className="kh-phone-bar">
        <button
          type="button"
          className="kh-phone-bar-btn"
          aria-label={menuLabel}
          aria-expanded={opened}
          aria-haspopup="dialog"
          onClick={() => {
            setOpenedOn(pathname);
            open();
          }}
        >
          <IconMenu2 size={ICON_SIZE.NAV} aria-hidden />
        </button>
        {props.brand ? (
          <SidebarLogo />
        ) : (
          <span className="kh-phone-bar-title kh-truncate" dir={dirOf(props.title)}>
            {props.title}
          </span>
        )}
      </header>
      <Drawer
        opened={opened}
        onClose={close}
        position={DRAWER_START_POSITION}
        size={PHONE_DRAWER_SIZE}
        title={menuLabel}
        closeOnEscape={!covered}
        returnFocus={openedOn === pathname}
        trapFocus
      >
        <nav className="kh-side kh-side-in-drawer" aria-label={navLabel}>
          {renderNav(close)}
        </nav>
      </Drawer>
    </>
  );
}
