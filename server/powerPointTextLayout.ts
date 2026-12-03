/** Native text repair shared by slide export and the PowerPoint regression check. */
export const SHORT_LABEL_LAYOUT_SCRIPT = String.raw`
function Repair-ShortSlideLabels($slide) {
  foreach ($label in $slide.Shapes) {
    try {
      if ($label.Type -ne 17 -or $label.Visible -eq 0) { continue }
      $frame = $label.TextFrame
      if ($frame.HasText -ne -1 -or [Math]::Abs([double]$label.Rotation) -gt 0.01) { continue }
      # Explicitly edited text uses fixed-size frames; respect the user's wrapping choice.
      if ($frame.AutoSize -ne 1) { continue }
      $text = [string]$frame.TextRange.Text
      # A single short token has no author-specified line break to preserve.
      if ($text.Length -lt 2 -or $text.Length -gt 16 -or $text -match '\s' -or $frame.TextRange.Lines().Count -le 1) { continue }

      $left = [double]$label.Left
      $top = [double]$label.Top
      $width = [double]$label.Width
      $height = [double]$label.Height
      $center = $left + $width / 2
      $autoSize = $frame.AutoSize
      $wordWrap = $frame.WordWrap
      $accepted = $false
      try {
        $frame.AutoSize = 0
        $frame.WordWrap = 0
        $naturalWidth = [double]$frame.TextRange.BoundWidth
        $newWidth = [Math]::Max($width, $naturalWidth + $frame.MarginLeft + $frame.MarginRight + 1)
        $newLeft = $center - $newWidth / 2
        # Do not expand arbitrary body text or spill into adjacent content. A nearby,
        # non-text container must enclose the original box and the proposed text.
        if ($newWidth -gt $width * 1.5) { continue }
        $containers = @($slide.Shapes | Where-Object {
          $_.Id -ne $label.Id -and $_.Visible -ne 0 -and
          $_.Type -ne 17 -and $_.Type -ne 6 -and
          ($_.HasTextFrame -ne -1 -or $_.TextFrame.HasText -ne -1) -and
          $_.Width -le $width * 3 -and $_.Height -le $height * 4 -and
          $_.Left -le ($left + 0.5) -and $_.Top -le ($top + 0.5) -and
          ($_.Left + $_.Width) -ge ($left + $width - 0.5) -and
          ($_.Top + $_.Height) -ge ($top + $height - 0.5) -and
          ($_.Left + 2) -le $newLeft -and
          ($_.Left + $_.Width - 2) -ge ($newLeft + $newWidth)
        })
        if ($containers.Count -eq 0) { continue }
        $label.Width = $newWidth
        $label.Left = $newLeft
        $accepted = $frame.TextRange.Lines().Count -eq 1
      } finally {
        if (-not $accepted) {
          $frame.WordWrap = $wordWrap
          $frame.AutoSize = $autoSize
          $label.Left = $left
          $label.Top = $top
          $label.Width = $width
          $label.Height = $height
        }
      }
    } catch {
      Write-Warning ('Short-label layout: ' + $_.Exception.Message)
    }
  }
}
`;
