# Recreate small Windows OCR fixtures using installed fonts.
Add-Type -AssemblyName System.Drawing
$font = [Drawing.Font]::new('Arial', 31, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
try {
    foreach ($case in @(
        @('blank', '', '#242635', 'White'),
        @('hud', 'HP 100/100   MP 25/25   XP 320', '#192235', 'White'),
        @('clock', '17:48   26.12.26', '#15171c', 'White'),
        @('russian', 'Настройки   Сохранить игру   Выйти', '#20212a', 'White'),
        @('short', 'No!', '#181426', 'Yellow'),
        @('sky', 'Take the second path.', '#79a7bf', 'White'),
        @('choices', "1. Wait for me.$([char]10)2. Open the door.", '#1d1613', '#ffed89')
    )) {
        $bitmap = [Drawing.Bitmap]::new(720,124)
        $canvas = [Drawing.Graphics]::FromImage($bitmap)
        $ink = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($case[3]))
        try {
            $canvas.Clear([Drawing.ColorTranslator]::FromHtml($case[2]))
            $canvas.TextRenderingHint = 'AntiAliasGridFit'
            if ($case[0] -eq 'sky') { $canvas.DrawString($case[1],$font,[Drawing.Brushes]::Black,32,28) }
            $canvas.DrawString($case[1],$font,$ink,30,26)
            $bitmap.Save((Join-Path $PSScriptRoot ("reader-" + $case[0] + ".png")), [Drawing.Imaging.ImageFormat]::Png)
        } finally { $ink.Dispose(); $canvas.Dispose(); $bitmap.Dispose() }
    }
} finally { $font.Dispose() }
