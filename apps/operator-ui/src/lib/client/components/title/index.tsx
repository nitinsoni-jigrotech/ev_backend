// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { motion } from 'framer-motion';
import React from 'react';
import { useTheme } from 'next-themes';

export interface LogoProps {
  collapsed?: boolean;
}

export const Logo: React.FC<LogoProps> = (props: LogoProps) => {
  const { collapsed = false } = props;
  const { theme } = useTheme();

  return (
    <div className="flex items-center justify-center w-full h-full gap-[6px] ml-2">
      {/* Icon portion (J + Plug inside circle) */}
      <motion.div
        initial={{ scale: 0.8 }}
        animate={{ scale: collapsed ? 0.9 : 1 }}
        className="relative flex items-center justify-center shrink-0 size-[38px] rounded-full border-[3px] border-[#57B532] overflow-hidden bg-transparent"
      >
        {/* The 'J' */}
        <span className="font-extrabold text-[22px] text-foreground leading-none mr-1">J</span>
        {/* The small plug element */}
        <div className="absolute right-0 top-1/2 -translate-y-1/2 w-[8px] h-[12px] bg-[#57B532] rounded-l-[3px]" />
      </motion.div>

      {/* Text portion */}
      {!collapsed && (
        <motion.div
          initial={{ opacity: 0, width: 0 }}
          animate={{ opacity: 1, width: 'auto' }}
          className="flex flex-col whitespace-nowrap pt-[2px]"
        >
          {/* <span className="font-bold text-foreground text-[16px] tracking-[0.05em] leading-none mb-1">
            JAKHAR'S
          </span>
          <span className="text-[#57B532] text-[10px] font-bold tracking-[0.15em] leading-none uppercase">
            POWER PONIT
          </span> */}
        </motion.div>
      )}
    </div>
  );
};
