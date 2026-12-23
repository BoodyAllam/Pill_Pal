import 'package:material_ui/material_ui.dart';

import '../core/theme.dart';

/// The PillPal "PP" mark, drawn in code so it stays sharp at any size:
/// a navy P in front of a blue P, with a capsule + plus inside the navy bowl.
class PillMark extends StatelessWidget {
  const PillMark({super.key, this.size = 72});
  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _MarkPainter()),
    );
  }
}

class _MarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 100, size.height / 100);

    // One "P" is 86 x 86 inside a 100 x 100 box; the back P is shifted by 14.
    Path pShape(double dx, double dy) {
      final stem = Path()
        ..addRRect(RRect.fromRectAndCorners(
          Rect.fromLTWH(dx, dy, 32, 86),
          topLeft: const Radius.circular(18),
          topRight: const Radius.circular(10),
          bottomLeft: const Radius.circular(14),
          bottomRight: const Radius.circular(14),
        ));
      final bowl = Path()
        ..addRRect(RRect.fromRectAndRadius(
          Rect.fromLTWH(dx, dy, 74, 60),
          const Radius.circular(30),
        ));
      return Path.combine(PathOperation.union, stem, bowl);
    }

    canvas.drawPath(pShape(14, 14), Paint()..color = AppColors.primary);
    canvas.drawPath(pShape(0, 0), Paint()..color = AppColors.navy);

    // Capsule inside the bowl.
    const cap = Rect.fromLTWH(14, 21, 50, 21);
    final capR = RRect.fromRectAndRadius(cap, const Radius.circular(10.5));
    canvas.save();
    canvas.clipRRect(capR);
    canvas.drawRect(
      Rect.fromLTWH(cap.left, cap.top, cap.width / 2, cap.height),
      Paint()..color = const Color(0xFFE8EDF5),
    );
    canvas.drawRect(
      Rect.fromLTWH(cap.center.dx, cap.top, cap.width / 2, cap.height),
      Paint()..color = AppColors.primary,
    );
    canvas.restore();

    // Plus sign on the blue half.
    final plus = Paint()
      ..color = Colors.white
      ..strokeWidth = 3.4
      ..strokeCap = StrokeCap.round;
    final c = Offset(cap.center.dx + cap.width / 4, cap.center.dy);
    canvas.drawLine(Offset(c.dx - 5, c.dy), Offset(c.dx + 5, c.dy), plus);
    canvas.drawLine(Offset(c.dx, c.dy - 5), Offset(c.dx, c.dy + 5), plus);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Mark + "PillPal" wordmark (+ optional tagline), like the brand logo.
class PillBrand extends StatelessWidget {
  const PillBrand({super.key, this.size = 56, this.tagline});
  final double size;
  final String? tagline;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(
      fontSize: size * 0.95,
      fontWeight: FontWeight.w900,
      fontStyle: FontStyle.italic,
      height: 1,
      letterSpacing: -1,
    );
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              PillMark(size: size * 1.25),
              SizedBox(width: size * 0.25),
              Directionality(
                textDirection: TextDirection.ltr,
                child: Text.rich(
                  TextSpan(children: [
                    TextSpan(text: 'Pill', style: style.copyWith(color: AppColors.navy)),
                    TextSpan(text: 'Pal', style: style.copyWith(color: AppColors.primary)),
                  ]),
                ),
              ),
            ],
          ),
        ),
        if (tagline != null) ...[
          SizedBox(height: size * 0.3),
          Text(
            tagline!,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: AppColors.navy.withValues(alpha: 0.8),
              fontSize: size * 0.3,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ],
    );
  }
}
