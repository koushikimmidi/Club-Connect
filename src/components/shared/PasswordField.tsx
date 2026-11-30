import React, { useState } from 'react';
import { IconButton, InputAdornment, TextFieldProps } from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { StyledInput } from './DesignSystem';

/** Password input with a show/hide toggle. */
export const PasswordField: React.FC<TextFieldProps> = (props) => {
    const [visible, setVisible] = useState(false);
    return (
        <StyledInput
            {...props}
            type={visible ? 'text' : 'password'}
            InputProps={{
                ...props.InputProps,
                endAdornment: (
                    <InputAdornment position="end">
                        <IconButton
                            aria-label={visible ? 'Hide password' : 'Show password'}
                            onClick={() => setVisible((v) => !v)}
                            onMouseDown={(e) => e.preventDefault()}
                            edge="end"
                            size="small"
                        >
                            {visible ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                        </IconButton>
                    </InputAdornment>
                ),
            }}
        />
    );
};
